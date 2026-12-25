/**
 * tests/unit/realtime-audio-modes.test.ts
 *
 * Both audio-capable Realtime paths:
 *  - WebSocket passthrough when a provider has a realtimeUrl
 *  - the gateway STT → text → TTS pipeline selected through the bridge
 */
import { describe, it, expect, beforeEach } from "vitest";
import http from "node:http";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser, getUserById } from "@/lib/db/users";
import { createApiKey } from "@/lib/db/keys";
import { createMediaProvider } from "@/lib/db/media-providers";
import { createProvider, updateProvider } from "@/lib/db/providers";
import { updateSettings } from "@/lib/db/settings";
import { listUsageByKey } from "@/lib/db/usage";
import { MINIMAX_STT_SPEC, MINIMAX_TTS_SPEC } from "@/lib/media/seeds";
import { pcm16ToWav } from "@/lib/realtime/audio";
import { createMediaAudioIo } from "@/lib/realtime/pipeline";
import { openRealtimeSession } from "@/lib/realtime/bridge";
import {
  buildRealtimeUpstream,
  defaultUpstreamConnector,
  openPassthrough,
  type UpstreamConnector,
} from "@/lib/realtime/passthrough";
import type { RealtimeAudioIo } from "@/lib/realtime/pipeline";
import {
  computeAcceptValue,
  encodeFrame,
  FrameParser,
  OPCODE,
  type ParsedFrame,
} from "@/lib/ws/frames";

const WS_KEY = "dGhlIHNhbXBsZSBub25jZQ==";

function clientFrame(payload: string | Buffer, opcode: number = OPCODE.TEXT, fin = true): Buffer {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, "utf8");
  const mask = Buffer.from([5, 6, 7, 8]);
  const masked = Buffer.from(data);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i & 3];
  const first = (fin ? 0x80 : 0) | opcode;
  const header =
    data.length < 126
      ? Buffer.from([first, 0x80 | data.length])
      : Buffer.concat([Buffer.from([first, 0x80 | 126]), Buffer.from([data.length >> 8, data.length & 0xff])]);
  return Buffer.concat([header, mask, masked]);
}

function collect(frames: NodeJS.ReadableStream) {
  const parser = new FrameParser({ requireMask: false });
  const seen: ParsedFrame[] = [];
  frames.on("data", (chunk: Buffer) => {
    seen.push(...parser.push(chunk));
  });
  return seen;
}

async function seed(opts: { realtimeUrl?: string | null } = {}) {
  const userRow = await createUser({
    username: "rt-mode-" + Math.random().toString(36).slice(2, 8),
    password: "x",
    quotaType: "credits",
    quotaLimit: 1000000,
    allowedModels: null,
  });
  const created = await createApiKey({ userId: userRow!.id, label: "l" });
  const provider = await createProvider({
    name: "RT-" + Math.random().toString(36).slice(2, 6),
    kind: "openai",
    baseUrl: "https://api.example.test/v1",
    apiKey: "sk-upstream",
    modelMapping: { "client-model": "upstream-model" },
    modelConfigs: {
      "client-model": {
        upstreamId: "upstream-model",
        clientId: "client-model",
        inputCost: 100,
        outputCost: 200,
      },
    },
    protocolMode: "preset",
    upstreamDialects: ["responses"],
    ...(opts.realtimeUrl !== undefined ? { realtimeUrl: opts.realtimeUrl } : {}),
  });
  await updateSettings({ realtimeEnabled: true });
  return { key: created.plainKey, keyRow: created.key, user: (await getUserById(userRow!.id))!, provider };
}

describe("realtimeUrl on a provider", () => {
  beforeEach(() => __resetDbForTest());

  it("persists, updates and can be cleared", async () => {
    const { provider } = await seed({ realtimeUrl: "wss://api.example.test/v1/realtime" });
    expect(provider.realtimeUrl).toBe("wss://api.example.test/v1/realtime");
    const updated = await updateProvider(provider.id, { realtimeUrl: "https://api.example.test/v1/realtime" });
    expect(updated?.realtimeUrl).toBe("https://api.example.test/v1/realtime");
    const cleared = await updateProvider(provider.id, { realtimeUrl: null });
    expect(cleared?.realtimeUrl).toBeNull();
  });
});

describe("WebSocket passthrough URL and headers", () => {
  it("maps the model, strips relay credentials and injects the provider key", async () => {
    const { provider } = await seed({ realtimeUrl: "wss://api.example.test/v1/realtime?region=cn" });
    const target = buildRealtimeUpstream({
      provider,
      clientModel: "client-model",
      clientUrl: new URL("http://localhost/v1/realtime?model=client-model&api_key=secret&extra=1"),
      requestHeaders: {
        authorization: "Bearer sk-relay-secret",
        "openai-beta": "realtime=v1",
        "user-agent": "test-client",
        "sec-websocket-protocol": "realtime",
      },
    });
    expect(target).not.toBeNull();
    const url = new URL(target!.url);
    expect(url.protocol).toBe("wss:");
    expect(url.searchParams.get("model")).toBe("upstream-model");
    expect(url.searchParams.get("region")).toBe("cn");
    expect(url.searchParams.get("extra")).toBe("1");
    expect(url.searchParams.get("api_key")).toBeNull();
    expect(target!.headers.Authorization).toBe("Bearer sk-upstream");
    expect(target!.headers["openai-beta"]).toBe("realtime=v1");
    expect(target!.headers["user-agent"]).toBe("test-client");
    expect(target!.protocols).toEqual(["realtime"]);
  });
});

describe("WebSocket passthrough relay", () => {
  beforeEach(() => __resetDbForTest());

  it("relays frames both ways and bills observed response.done usage", async () => {
    const { keyRow, user, provider } = await seed({ realtimeUrl: "wss://api.example.test/v1/realtime" });
    const sentText: string[] = [];
    const sentBinary: Buffer[] = [];
    let upstreamClosed = false;
    let handlers: Parameters<UpstreamConnector>[2] | null = null;
    const connect: UpstreamConnector = async (_url, opts) => {
      expect(opts.headers.Authorization).toBe("Bearer sk-upstream");
      return {
        sendText: (t) => sentText.push(t),
        sendBinary: (b) => sentBinary.push(b),
        close: () => {
          upstreamClosed = true;
        },
      };
    };
    const wrapped: UpstreamConnector = async (url, opts, h) => {
      handlers = h;
      return connect(url, opts, h);
    };

    const opened = await openPassthrough({
      provider,
      apiKey: keyRow,
      user,
      clientModel: "client-model",
      clientUrl: new URL("http://localhost/v1/realtime?model=client-model"),
      requestHeaders: { authorization: "Bearer sk-relay-ok" },
      connect: wrapped,
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) throw new Error("unreachable");
    const frames = collect(opened.frames);

    opened.frames.write(clientFrame(JSON.stringify({ type: "session.update", session: {} })));
    await new Promise((r) => setTimeout(r, 20));
    expect(sentText).toEqual([JSON.stringify({ type: "session.update", session: {} })]);

    handlers!.onMessage(
      JSON.stringify({
        type: "response.done",
        response: { id: "r1", usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } },
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(frames.some((f) => f.opcode === OPCODE.TEXT && f.payload.toString("utf8").includes("response.done"))).toBe(true);

    for (let i = 0; i < 20; i++) {
      const logs = await listUsageByKey(keyRow.id);
      if (logs.length > 0) {
        expect(logs[0].promptTokens).toBe(10);
        expect(logs[0].completionTokens).toBe(5);
        expect(logs[0].model).toBe("client-model");
        break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    const logs = await listUsageByKey(keyRow.id);
    expect(logs).toHaveLength(1);

    handlers!.onClose(1000, "");
    await new Promise((r) => setTimeout(r, 20));
    expect(frames.some((f) => f.opcode === OPCODE.CLOSE)).toBe(true);
    expect(upstreamClosed || frames.some((f) => f.opcode === OPCODE.CLOSE)).toBe(true);
  });

  it("answers a client ping locally and forwards fragmented messages", async () => {
    const { keyRow, user, provider } = await seed({ realtimeUrl: "wss://api.example.test/v1/realtime" });
    const sentText: string[] = [];
    const connect: UpstreamConnector = async () => ({
      sendText: (t) => sentText.push(t),
      sendBinary: () => {},
      close: () => {},
    });
    const opened = await openPassthrough({
      provider,
      apiKey: keyRow,
      user,
      clientModel: "client-model",
      clientUrl: new URL("http://localhost/v1/realtime?model=client-model"),
      requestHeaders: {},
      connect,
    });
    if (!opened.ok) throw new Error("unreachable");
    const frames = collect(opened.frames);
    opened.frames.write(clientFrame("", OPCODE.PING));
    opened.frames.write(clientFrame('{"type":"a', OPCODE.TEXT, false));
    opened.frames.write(clientFrame('bc"}', OPCODE.CONTINUATION, true));
    await new Promise((r) => setTimeout(r, 20));
    expect(frames.some((f) => f.opcode === OPCODE.PONG)).toBe(true);
    expect(sentText).toEqual(['{"type":"abc"}']);
  });
});

describe("default upstream WebSocket connector", () => {
  it("connects with injected headers and relays messages against a real local WebSocket server", async () => {
    let receivedText = "";
    let receivedAuth = "";
    const holder: { socket?: { destroy: () => void } } = {};
    const server = http.createServer();
    server.on("upgrade", (req, socket) => {
      holder.socket = socket;
      receivedAuth = String(req.headers.authorization ?? "");
      const key = String(req.headers["sec-websocket-key"] ?? "");
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${computeAcceptValue(key)}\r\n\r\n`,
      );
      const parser = new FrameParser({ requireMask: true });
      socket.on("data", (chunk: Buffer) => {
        for (const frame of parser.push(chunk)) {
          if (frame.opcode !== OPCODE.TEXT) continue;
          receivedText += frame.payload.toString("utf8");
          socket.write(encodeFrame(OPCODE.TEXT, Buffer.from('{"type":"session.created"}')));
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    try {
      const message = await new Promise<string>(async (resolve, reject) => {
        try {
          const socket = await defaultUpstreamConnector(
            `ws://127.0.0.1:${address.port}/v1/realtime?model=upstream`,
            { headers: { Authorization: "Bearer sk-upstream" }, protocols: [] },
            {
              onMessage: (data) => {
                if (typeof data === "string") resolve(data);
              },
              onClose: () => {},
              onError: (err) => reject(new Error(err)),
            },
          );
          socket.sendText('{"type":"session.update"}');
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
      expect(message).toContain("session.created");
      expect(receivedAuth).toBe("Bearer sk-upstream");
      expect(receivedText).toBe('{"type":"session.update"}');
    } finally {
      holder.socket?.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("bridge selects passthrough or the gateway audio pipeline", () => {
  beforeEach(() => __resetDbForTest());

  it("uses passthrough when realtimeUrl is configured", async () => {
    const { key, provider } = await seed({ realtimeUrl: "wss://api.example.test/v1/realtime" });
    let connectedUrl = "";
    const connect: UpstreamConnector = async (url) => {
      connectedUrl = url;
      return { sendText: () => {}, sendBinary: () => {}, close: () => {} };
    };
    const result = await openRealtimeSession(
      {
        headers: { authorization: `Bearer ${key}`, "sec-websocket-key": WS_KEY },
        url: "/v1/realtime?model=client-model",
      },
      { connect },
    );
    expect(result.ok).toBe(true);
    expect(connectedUrl).toContain("wss://api.example.test/v1/realtime");
    expect(connectedUrl).toContain("model=upstream-model");
    expect(provider.realtimeUrl).toBeTruthy();
  });

  it("uses the gateway pipeline with configured query models when no realtimeUrl exists", async () => {
    const { key } = await seed();
    let seenArgs: Record<string, unknown> | null = null;
    const audio: RealtimeAudioIo = {
      available: true,
      sttModel: "asr-1.0",
      ttsModel: "speech-2.8-hd",
      transcribe: async () => ({ ok: true, value: "" }),
      synthesize: async () => ({ ok: true, value: Buffer.alloc(0) }),
    };
    const result = await openRealtimeSession(
      {
        headers: { authorization: `Bearer ${key}`, "sec-websocket-key": WS_KEY },
        url: "/v1/realtime?model=client-model&stt_model=asr-1.0&tts_model=speech-2.8-hd&voice=female-shaonv",
      },
      {
        createAudioIo: async (args) => {
          seenArgs = args as unknown as Record<string, unknown>;
          return audio;
        },
      },
    );
    expect(result.ok).toBe(true);
    expect(seenArgs).toMatchObject({
      sttModel: "asr-1.0",
      ttsModel: "speech-2.8-hd",
      voice: "female-shaonv",
    });
  });

  it("passes the administrator's default audio models when the URL omits them", async () => {
    const { key } = await seed();
    await updateSettings({
      realtimeDefaultSttModel: "asr-default",
      realtimeDefaultTtsModel: "tts-default",
    });
    let seenArgs: Record<string, unknown> | null = null;
    const result = await openRealtimeSession(
      {
        headers: { authorization: `Bearer ${key}`, "sec-websocket-key": WS_KEY },
        url: "/v1/realtime?model=client-model",
      },
      {
        createAudioIo: async (args) => {
          seenArgs = args as unknown as Record<string, unknown>;
          return {
            available: true,
            sttModel: "asr-default",
            ttsModel: "tts-default",
            transcribe: async () => ({ ok: true, value: "" }),
            synthesize: async () => ({ ok: true, value: Buffer.alloc(0) }),
          };
        },
      },
    );
    expect(result.ok).toBe(true);
    expect(seenArgs).toMatchObject({
      sttModel: "asr-default",
      ttsModel: "tts-default",
    });
  });

  it("the media-backed audio io discovers STT/TTS models and resamples TTS WAV to 24k pcm16", async () => {
    const { keyRow, user } = await seed();
    await createMediaProvider({
      name: "Media-rt-" + Math.random().toString(36).slice(2, 6),
      baseUrl: "https://media.example.test",
      apiKey: "sk-media",
      models: {
        "asr-1.0": { upstreamId: "asr-1.0", pricePerItem: 0, enabled: true },
        "speech-2.8-hd": { upstreamId: "speech-2.8-hd", pricePerItem: 0, enabled: true },
      },
      specs: [MINIMAX_STT_SPEC, MINIMAX_TTS_SPEC],
    });
    // 48 kHz mono source: 480 samples = 10ms, should become 240 samples at 24k.
    const source = Buffer.alloc(480 * 2);
    for (let i = 0; i < 480; i++) source.writeInt16LE(Math.round(Math.sin(i / 10) * 10000), i * 2);
    const wav = pcm16ToWav(source, 48000);
    let sawStt = false;
    let sawTts = false;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/v1/speech_to_text")) {
        sawStt = true;
        return new Response(
          JSON.stringify({ text: "hello", trace_id: "t1", base_resp: { status_code: 0, status_msg: "ok" } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/v1/t2a_v2")) {
        sawTts = true;
        return new Response(
          JSON.stringify({
            data: { audio: wav.toString("hex") },
            base_resp: { status_code: 0, status_msg: "ok" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("unexpected", { status: 404 });
    }) as typeof fetch;

    const io = await createMediaAudioIo({
      apiKey: keyRow,
      user,
      voice: "female-shaonv",
      fetchImpl,
    });
    expect(io.available).toBe(true);
    expect(io.sttModel).toBe("asr-1.0");
    expect(io.ttsModel).toBe("speech-2.8-hd");

    const transcribed = await io.transcribe({ pcm: source });
    expect(transcribed).toEqual({ ok: true, value: "hello" });
    expect(sawStt).toBe(true);

    const synthesized = await io.synthesize({ text: "hello" });
    expect(synthesized.ok).toBe(true);
    if (synthesized.ok) {
      expect(synthesized.value.length).toBe(240 * 2);
    }
    expect(sawTts).toBe(true);
  });

  it("uploads a file for stored STT specs that still map the upload at $.file", async () => {
    const { keyRow, user } = await seed();
    // A stored spec from before the template switched from $.file to $.image.
    const legacyStt = {
      ...MINIMAX_STT_SPEC,
      request: {
        model: "$.model",
        file: { $file: { path: "$.file", filename: "$.filename" } },
        response_format: { $const: "json" },
      },
    };
    await createMediaProvider({
      name: "Media-legacy-" + Math.random().toString(36).slice(2, 6),
      baseUrl: "https://media.example.test",
      apiKey: "sk-media",
      models: {
        "asr-1.0": { upstreamId: "asr-1.0", pricePerItem: 0, enabled: true },
        "speech-2.8-hd": { upstreamId: "speech-2.8-hd", pricePerItem: 0, enabled: true },
      },
      specs: [legacyStt, MINIMAX_TTS_SPEC],
    });
    let uploadedName = "";
    let uploadedType = "";
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body;
      expect(body instanceof FormData).toBe(true);
      const file = (body as FormData).get("file");
      expect(file instanceof Blob).toBe(true);
      uploadedName = (file as File).name;
      uploadedType = (file as File).type;
      return new Response(
        JSON.stringify({ text: "hello", trace_id: "t1", base_resp: { status_code: 0, status_msg: "ok" } }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    const io = await createMediaAudioIo({ apiKey: keyRow, user, fetchImpl });
    const outcome = await io.transcribe({ pcm: Buffer.from([0, 1, 0, 2]) });
    expect(outcome).toEqual({ ok: true, value: "hello" });
    expect(uploadedName).toBe("input.wav");
    expect(uploadedType).toBe("audio/wav");
  });
});
