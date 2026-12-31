/**
 * tests/unit/assistant-voice-http.test.ts
 *
 * The assistant's plain-HTTP voice path: browser audio → STT media model →
 * the ordinary text assistant → TTS media model. These pin the route
 * decisions, the PCM/WAV conversion, and the absence of the retired Realtime
 * WebSocket surface.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

let currentStore: import("@/lib/auth/session").InMemoryCookieStore | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => currentStore,
}));

import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import { createMediaProvider } from "@/lib/db/media-providers";
import {
  createAssistantCredential,
  setAssistantCredentialEnabled,
} from "@/lib/db/assistant-keys";
import { saveAssistantSettings } from "@/lib/db/assistant";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";
import { __resetAssistantRateLimitForTest } from "@/lib/assistant/rate-limit";
import { POST as TRANSCRIBE } from "@/app/api/assistant/voice/transcribe/route";
import { POST as SPEAK } from "@/app/api/assistant/voice/speak/route";
import {
  pcm16ToWav,
  parseWav,
  wavToVoicePcm,
  VOICE_SAMPLE_RATE,
} from "@/lib/voice/audio";
import {
  float32ToPcm16Base64,
  bytesToBase64,
  base64ToBytes,
} from "@/lib/voice/browser-audio";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

function postJson(url: string, body: unknown): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function headerOf(init: RequestInit, name: string): string | null {
  const headers = init.headers;
  if (!headers) return null;
  if (headers instanceof Headers) return headers.get(name);
  if (Array.isArray(headers)) {
    const hit = headers.find(([key]) => key.toLowerCase() === name.toLowerCase());
    return hit ? hit[1] : null;
  }
  const record = headers as Record<string, string>;
  const key = Object.keys(record).find((entry) => entry.toLowerCase() === name.toLowerCase());
  return key ? record[key] : null;
}

function pcmBase64(samples = 512, sample = 0.25): string {
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    pcm.writeInt16LE(Math.round(sample * 32767), i * 2);
  }
  return pcm.toString("base64");
}

describe("voice audio helpers", () => {
  it("wraps PCM16 in a WAV and parses it back", () => {
    const pcm = Buffer.alloc(240 * 2);
    for (let i = 0; i < 240; i++) pcm.writeInt16LE(i - 120, i * 2);
    const wav = pcm16ToWav(pcm);
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
    const parsed = parseWav(wav);
    expect(parsed).toBeTruthy();
    expect(parsed!.sampleRate).toBe(VOICE_SAMPLE_RATE);
    expect(parsed!.pcm.equals(pcm)).toBe(true);
  });

  it("resamples 48 kHz WAV to 24 kHz PCM for playback", () => {
    const pcm48 = Buffer.alloc(480 * 2);
    for (let i = 0; i < 480; i++) pcm48.writeInt16LE(i * 10, i * 2);
    // Build the WAV at 48 kHz by patching the header rate fields.
    const wav = pcm16ToWav(pcm48, 48000);
    const normalized = wavToVoicePcm(wav);
    expect(normalized).toBeTruthy();
    expect(normalized!.length).toBe(240 * 2);
    expect(normalized!.readInt16LE(0)).toBe(0);
  });

  it("converts mono float samples to 24 kHz PCM16 base64", () => {
    const samples = new Float32Array(4800).fill(0.5);
    const encoded = float32ToPcm16Base64(samples, 48000);
    expect(encoded.bytes).toBe(2400 * 2);
    expect(encoded.durationMs).toBe(100);
    const roundTrip = base64ToBytes(encoded.base64);
    expect(roundTrip.length).toBe(encoded.bytes);
    expect(bytesToBase64(roundTrip)).toBe(encoded.base64);
  });
});

describe("the HTTP voice routes", () => {
  let user: import("@/lib/db/types").User;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    __resetDbForTest();
    __resetAssistantRateLimitForTest();
    currentStore = new InMemoryCookieStore();
    user = (await createUser({
      username: "voice-" + Math.random().toString(36).slice(2, 8),
      password: "correct horse battery",
      displayName: "voice tester",
      quotaType: "credits",
      quotaLimit: 1_000_000,
    }))!;
    const session = await getSessionFromStore(currentStore);
    session.userId = user.id;
    session.username = user.username;
    session.role = user.role;
    await session.save();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    currentStore = null;
  });

  async function switchOnAccountMode(): Promise<void> {
    await createAssistantCredential(user.id);
    await setAssistantCredentialEnabled(user.id, true);
    await saveAssistantSettings(user.id, {
      baseUrl: "",
      model: "",
      accountModel: "gpt-4o",
      credentialMode: "account",
    });
  }

  async function seedOpenAiAudio(): Promise<void> {
    await createMediaProvider({
      name: "OpenAI Audio",
      baseUrl: "https://api.openai.com/v1",
      apiKey: "vendor-key",
      mode: "preset",
      presetId: "openai-audio",
      models: {
        "whisper-1": { upstreamId: "whisper-1", pricePerItem: 1, enabled: true },
        "tts-1": { upstreamId: "tts-1", pricePerItem: 1, enabled: true },
      },
    });
  }

  it("requires a session", async () => {
    currentStore = new InMemoryCookieStore();
    const res = await TRANSCRIBE(
      postJson("http://localhost/api/assistant/voice/transcribe", { audio: pcmBase64() }),
    );
    expect(res.status).toBe(401);
    const speak = await SPEAK(
      postJson("http://localhost/api/assistant/voice/speak", { text: "hello" }),
    );
    expect(speak.status).toBe(401);
  });

  it("validates malformed or empty audio and empty text", async () => {
    const bad = await TRANSCRIBE(
      postJson("http://localhost/api/assistant/voice/transcribe", { audio: "!!!" }),
    );
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe("bad_audio");

    const empty = await TRANSCRIBE(
      postJson("http://localhost/api/assistant/voice/transcribe", { audio: "====" }),
    );
    expect(empty.status).toBe(400);
    expect((await empty.json()).error.code).toBe("empty_audio");

    const noText = await SPEAK(
      postJson("http://localhost/api/assistant/voice/speak", { text: "" }),
    );
    expect(noText.status).toBe(400);
  });

  it("reports a missing speech model instead of guessing one", async () => {
    await switchOnAccountMode();
    const stt = await TRANSCRIBE(
      postJson("http://localhost/api/assistant/voice/transcribe", { audio: pcmBase64() }),
    );
    expect(stt.status).toBe(409);
    expect((await stt.json()).error.code).toBe("no_stt_model");

    const tts = await SPEAK(
      postJson("http://localhost/api/assistant/voice/speak", { text: "回答" }),
    );
    expect(tts.status).toBe(409);
    expect((await tts.json()).error.code).toBe("no_tts_model");
  });

  it("transcribes pcm16 audio through the deployment STT media model", async () => {
    await switchOnAccountMode();
    await seedOpenAiAudio();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ text: "你好，世界" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const res = await TRANSCRIBE(
      postJson("http://localhost/api/assistant/voice/transcribe", {
        audio: pcmBase64(),
        language: "zh",
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: { text: string } };
    expect(json.ok).toBe(true);
    expect(json.data.text).toBe("你好，世界");

    const call = fetchMock.mock.calls[0];
    expect(String(call[0])).toBe("https://api.openai.com/v1/audio/transcriptions");
    const init = call[1] as RequestInit;
    expect(headerOf(init, "authorization")).toBe("Bearer vendor-key");
    expect(init.body).toBeInstanceOf(FormData);
    const form = init.body as FormData;
    expect(form.get("model")).toBe("whisper-1");
    expect(form.get("language")).toBe("zh");
    const file = form.get("file");
    expect(file).toBeInstanceOf(Blob);
    expect((file as Blob).size).toBeGreaterThan(44);
    expect((file as File).name || String(file)).toContain("voice.wav");
  });

  it("synthesizes an answer through the deployment TTS model and returns 24 kHz PCM", async () => {
    await switchOnAccountMode();
    await seedOpenAiAudio();
    const sourcePcm = Buffer.alloc(240 * 2);
    for (let i = 0; i < 240; i++) sourcePcm.writeInt16LE(i - 120, i * 2);
    const wav = pcm16ToWav(sourcePcm, 24000);
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array(wav), {
        status: 200,
        headers: { "content-type": "audio/wav" },
      }),
    );

    const res = await SPEAK(
      postJson("http://localhost/api/assistant/voice/speak", { text: "这是回答" }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      data: { audioBase64: string; contentType: string };
    };
    expect(json.ok).toBe(true);
    expect(json.data.contentType).toBe("audio/pcm;rate=24000");
    const returned = Buffer.from(json.data.audioBase64, "base64");
    expect(returned.equals(sourcePcm)).toBe(true);

    const call = fetchMock.mock.calls[0];
    expect(String(call[0])).toBe("https://api.openai.com/v1/audio/speech");
    const init = call[1] as RequestInit;
    expect(headerOf(init, "authorization")).toBe("Bearer vendor-key");
    const sent = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(sent.model).toBe("tts-1");
    expect(sent.input).toBe("这是回答");
    expect(sent.response_format).toBe("wav");
    // The template declares the first compatible voice; the default picks it.
    expect(sent.voice).toBe("alloy");
  });

  it("needs a gateway credential on the key path when the user has no speech provider of their own", async () => {
    await seedOpenAiAudio();
    // No assistant settings row → key mode; no relayKey supplied.
    const res = await TRANSCRIBE(
      postJson("http://localhost/api/assistant/voice/transcribe", { audio: pcmBase64() }),
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("no_credential");
  });
});

describe("the retired Realtime WebSocket is gone", () => {
  it("has no custom server, no /v1/realtime route, and starts with next start", () => {
    expect(existsSync(join(ROOT, "server.mjs"))).toBe(false);
    expect(existsSync(join(ROOT, "src", "app", "api", "v1", "realtime", "route.ts"))).toBe(false);
    expect(existsSync(join(ROOT, "src", "app", "api", "assistant", "realtime"))).toBe(false);
    expect(existsSync(join(ROOT, "src", "app", "api", "assistant", "test-realtime"))).toBe(false);
    expect(existsSync(join(ROOT, "src", "app", "api", "models", "probe-realtime"))).toBe(false);
    const pkg = JSON.parse(read("package.json")) as { scripts: { start: string } };
    expect(pkg.scripts.start).toBe("next start");
  });

  it("wires the assistant composer to the plain HTTP voice routes", () => {
    const composer = [
      read("src", "features", "assistant", "components", "Composer.tsx"),
      read("src", "features", "assistant", "hooks", "useAssistantSession.ts"),
      read("src", "features", "assistant", "api.ts"),
    ].join("\n");
    expect(composer).toContain("/api/assistant/voice/transcribe");
    expect(composer).toContain("/api/assistant/voice/speak");
    expect(composer).toContain("useMicrophoneCapture");
    expect(composer).not.toContain("RealtimeVoicePanel");
    expect(composer).not.toContain("/api/assistant/realtime");
    const workspace = read(
      "src",
      "app",
      "(user)",
      "dashboard",
      "models",
      "ModelsWorkspace.tsx",
    );
    expect(workspace).not.toContain("RealtimeTester");
    expect(workspace).not.toContain('"realtime"');
  });
});
