/**
 * Assistant media providers and Realtime settings.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import http from "node:http";

let currentStore: import("@/lib/auth/session").InMemoryCookieStore | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => currentStore,
}));

import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";
import { encryptSecret } from "@/lib/crypto/secrets";
import {
  mediaProvidersProblem,
  templateModels,
  type AssistantMediaProviderStored,
} from "@/lib/assistant/media-config";
import { runAssistantMediaRequest } from "@/lib/assistant/media-runtime";
import { realtimeConfigured, realtimeConfigProblem } from "@/lib/assistant/realtime-config";
import { GET, PUT } from "@/app/api/assistant/settings/route";
import { POST as POST_REALTIME } from "@/app/api/assistant/realtime/route";
import { __resetAssistantRateLimitForTest } from "@/lib/assistant/rate-limit";
import { FrameParser, OPCODE, encodeFrame, computeAcceptValue } from "@/lib/ws/frames";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

async function login(): Promise<string> {
  const user = await createUser({
    username: "am-" + Math.random().toString(36).slice(2, 8),
    password: "correct horse battery",
    displayName: "tester",
  });
  currentStore = new InMemoryCookieStore();
  const session = await getSessionFromStore(currentStore);
  session.userId = user!.id;
  session.username = user!.username;
  session.role = user!.role;
  await session.save();
  return user!.id;
}

function put(body: unknown): Promise<Response> {
  return PUT(
    new Request("http://localhost/api/assistant/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

function base(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    credentialMode: "account",
    baseUrl: "",
    model: "",
    accountModel: "gpt-4o",
    ...over,
  };
}

const imageProvider = {
  id: "p-image",
  name: "我的 MiniMax 图片",
  templateId: "minimax-image",
  baseUrl: "https://vendor.test",
  apiKey: "vendor-key",
  models: [
    {
      id: "m1",
      name: "我的画图",
      upstreamId: "image-01-live",
      capability: "image.generate" as const,
      enabled: true,
    },
    {
      id: "m2",
      name: "备用画图",
      upstreamId: "image-01",
      capability: "image.generate" as const,
      enabled: false,
    },
  ],
};

describe("assistant media provider config", () => {
  beforeEach(() => {
    __resetDbForTest();
    currentStore = null;
  });

  it("derives template models with capabilities", () => {
    const image = templateModels("minimax-image");
    expect(image).toContainEqual({ upstreamId: "image-01-live", capability: "image.generate" });
    const speech = templateModels("minimax-speech");
    expect(speech).toContainEqual({ upstreamId: "speech-2.8-hd", capability: "audio.tts" });
    expect(speech).toContainEqual({ upstreamId: "asr-1.0", capability: "audio.stt" });
  });

  it("rejects a private media Base URL through the API", async () => {
    await login();
    const res = await put(
      base({
        mediaProviders: [{ ...imageProvider, baseUrl: "http://127.0.0.1:8080" }],
      }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("private_media_url");
  });

  it("rejects duplicate local display names across providers", () => {
    const second = {
      ...imageProvider,
      id: "p-image-2",
      name: "第二个服务商",
      apiKey: "other-key",
    };
    expect(mediaProvidersProblem([imageProvider, imageProvider])).toMatch(/重复/);
    expect(mediaProvidersProblem([imageProvider, second])).toMatch(/重复/);
    const renamed = {
      ...second,
      models: second.models.map((m) => ({ ...m, name: `${m.name}-2` })),
    };
    expect(mediaProvidersProblem([imageProvider, renamed])).toBeNull();
  });

  it("round-trips multiple providers, encrypts keys, keeps them and hides them from the API", async () => {
    await login();
    const res = await put(
      base({
        mediaProviders: [
          imageProvider,
          {
            id: "p-speech",
            name: "我的语音",
            templateId: "minimax-speech",
            baseUrl: "https://speech.test",
            apiKey: "speech-key",
            models: [
              { id: "s1", name: "我的朗读", upstreamId: "speech-2.8-hd", capability: "audio.tts" as const, enabled: true },
              { id: "s2", name: "我的听写", upstreamId: "asr-1.0", capability: "audio.stt" as const, enabled: false },
            ],
          },
        ],
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      data: { settings: { mediaProviders: Array<{ hasApiKey: boolean; encryptedApiKey?: string }> } };
    };
    expect(body.ok).toBe(true);
    expect(body.data.settings.mediaProviders).toHaveLength(2);
    expect(body.data.settings.mediaProviders[0].hasApiKey).toBe(true);
    expect(JSON.stringify(body.data.settings)).not.toContain("vendor-key");

    // Saving again without keys keeps the encrypted secret.
    const again = await put(
      base({
        mediaProviders: [
          { ...imageProvider, apiKey: undefined },
          { ...imageProvider, id: "p-second", name: "第二个", apiKey: "second-key", models: [{ ...imageProvider.models[0], id: "x", name: "第二张图" }] },
        ],
      }),
    );
    expect(again.status).toBe(200);
    const fetched = (await (await GET()).json()) as { data: { settings: { mediaProviders: unknown[] } } };
    expect(fetched.data.settings.mediaProviders).toHaveLength(2);
  });

  it("rejects a duplicate display name through the API", async () => {
    await login();
    const res = await put(
      base({
        mediaProviders: [
          imageProvider,
          { ...imageProvider, id: "p2", name: "B", apiKey: "k2" },
        ],
      }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("bad_media_config");
  });

  it("runs a media request against the user's vendor with the upstream model id", async () => {
    const stored: AssistantMediaProviderStored = {
      id: "p-image",
      name: "我的 MiniMax 图片",
      templateId: "minimax-image",
      baseUrl: "https://vendor.test",
      encryptedApiKey: encryptSecret("vendor-key"),
      models: imageProvider.models,
    };
    let seenUrl = "";
    let seenAuth = "";
    let seenBody: Record<string, unknown> = {};
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input);
      seenAuth = new Headers(init?.headers as HeadersInit).get("authorization") ?? "";
      seenBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          data: { image_urls: ["https://img.test/a.png"] },
          metadata: { success_count: 1 },
          base_resp: { status_code: 0, status_msg: "ok" },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    const outcome = await runAssistantMediaRequest({
      target: { provider: stored, model: stored.models[0] },
      capability: "image.generate" as const,
      input: { model: "image-01-live", prompt: "a cat", n: 1, extra: { prompt: "a cat" } },
      fetchImpl,
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) throw new Error("unreachable");
    expect(seenUrl).toBe("https://vendor.test/v1/image_generation");
    expect(seenAuth).toBe("Bearer vendor-key");
    expect(seenBody.model).toBe("image-01-live");
    expect(outcome.result.items[0]).toEqual({ kind: "url", value: "https://img.test/a.png" });
  });

  it("exposes media provider fields in the settings panel source", () => {
    const panel = read("src", "app", "(user)", "dashboard", "assistant", "AssistantSettingsPanel.tsx");
    expect(panel).toContain("<MediaProvidersEditor");
    expect(panel).toContain("<RealtimeSettingsFields");
    expect(panel).toContain("mediaProviders: mediaProvidersPayload");
    expect(panel).toContain("realtime: realtimePayload");
    const editor = read("src", "app", "(user)", "dashboard", "assistant", "AssistantMediaSettings.tsx");
    expect(editor).toContain("enabled: model.enabled");
    expect(editor).toContain("value={model.name}");
    expect(editor).toContain("onClick={addProvider}");
    expect(editor).toContain("assistant.settings.media.addProvider");
  });
});

describe("assistant Realtime config and route", () => {
  beforeEach(() => {
    __resetDbForTest();
    __resetAssistantRateLimitForTest();
    currentStore = null;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    currentStore = null;
  });

  it("validates Realtime config shapes", () => {
    expect(realtimeConfigured(null)).toBe(false);
    expect(realtimeConfigured({ mode: "account", model: "" })).toBe(false);
    expect(realtimeConfigured({ mode: "account", model: "m" })).toBe(true);
    expect(realtimeConfigured({ mode: "gateway", model: "m", hasApiKey: false })).toBe(false);
    expect(realtimeConfigured({ mode: "gateway", model: "m", hasApiKey: true })).toBe(true);
    expect(realtimeConfigProblem({ mode: "custom", baseUrl: "not-a-url", model: "m" })).toMatch(/ws/);
    expect(realtimeConfigProblem({ mode: "custom", baseUrl: "wss://up.test/v1/realtime", model: "m" })).toBeNull();
    expect(realtimeConfigProblem({ mode: "gateway", model: "m", effectiveHasKey: false })).toMatch(/密钥/);
  });

  it("saves Realtime config through the settings API and hides the key", async () => {
    await login();
    const res = await put(
      base({
        realtime: {
          mode: "custom",
          baseUrl: "wss://up.test/v1/realtime",
          apiKey: "rt-secret",
          model: "rt-model",
          voice: "alloy",
        },
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      data: { settings: { realtime: { mode: string; hasApiKey: boolean; model: string; voice: string } } };
    };
    expect(json.data.settings.realtime).toMatchObject({
      mode: "custom",
      hasApiKey: true,
      model: "rt-model",
      voice: "alloy",
    });
    expect(JSON.stringify(json.data.settings)).not.toContain("rt-secret");

    const bad = await put(base({ realtime: { mode: "custom", baseUrl: "x", model: "m" } }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe("bad_realtime_config");
  });

  it("refuses a Realtime turn before configuration", async () => {
    await login();
    const res = await POST_REALTIME(
      new Request("http://localhost/api/assistant/realtime", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "hi" }),
      }),
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("realtime_not_configured");
  });

  it("runs one Realtime turn against a custom upstream WebSocket", async () => {
    await login();
    const saved = await put(
      base({
        realtime: {
          mode: "custom",
          baseUrl: "ws://127.0.0.1:1/v1/realtime",
          apiKey: "up-key",
          model: "rt-model",
        },
      }),
    );
    expect(saved.status).toBe(200);
    // Point the stored config at a real local WebSocket server.
    const holder: { socket?: { destroy: () => void } } = {};
    const server = http.createServer();
    server.on("upgrade", (req, socket) => {
      holder.socket = socket;
      const key = String(req.headers["sec-websocket-key"] ?? "");
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${computeAcceptValue(key)}\r\n\r\n`,
      );
      const parser = new FrameParser({ requireMask: true });
      socket.on("data", (chunk: Buffer) => {
        for (const frame of parser.push(chunk)) {
          if (frame.opcode !== OPCODE.TEXT) continue;
          const event = JSON.parse(frame.payload.toString("utf8")) as { type?: string };
          if (event.type !== "response.create") continue;
          socket.write(encodeFrame(OPCODE.TEXT, Buffer.from(JSON.stringify({ type: "response.created", response_id: "r1" }))));
          socket.write(encodeFrame(OPCODE.TEXT, Buffer.from(JSON.stringify({ type: "response.audio_transcript.delta", delta: "你好" }))));
          socket.write(encodeFrame(OPCODE.TEXT, Buffer.from(JSON.stringify({ type: "response.audio.delta", delta: "AAAA" }))));
          socket.write(encodeFrame(OPCODE.TEXT, Buffer.from(JSON.stringify({ type: "response.done", response: { id: "r1", status: "completed", usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 } } }))));
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    try {
      // Replace the port in the stored row via the same API route.
      const { getAssistantSettings } = await import("@/lib/db/assistant");
      const stored = await getAssistantSettings((await (await import("@/lib/db/users")).listUsers()).users[0].id);
      expect(stored?.realtime).toBeTruthy();
      const res = await put(
        base({
          realtime: {
            mode: "custom",
            baseUrl: `ws://127.0.0.1:${address.port}/v1/realtime`,
            model: "rt-model",
          },
        }),
      );
      expect(res.status).toBe(200);
      const turn = await POST_REALTIME(
        new Request("http://localhost/api/assistant/realtime", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text: "hello" }),
        }),
      );
      expect(turn.status).toBe(200);
      const body = (await turn.json()) as {
        ok: boolean;
        data: { answer: string; audioBase64: string; usage: { total: number } };
      };
      expect(body.ok).toBe(true);
      expect(body.data.answer).toBe("你好");
      expect(body.data.audioBase64).toBe("AAAA");
      expect(body.data.usage.total).toBe(3);
    } finally {
      holder.socket?.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
