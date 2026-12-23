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
import { createUser, getUserById } from "@/lib/db/users";
import { createMediaProvider } from "@/lib/db/media-providers";
import {
  createAssistantCredential,
  setAssistantCredentialEnabled,
} from "@/lib/db/assistant-keys";
import { executeTool } from "@/lib/assistant/tools";
import { MINIMAX_IMAGE_SPEC } from "@/lib/media/seeds";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";
import { encryptSecret } from "@/lib/crypto/secrets";
import {
  mediaProvidersProblem,
  templateModels,
  templateSpecFor,
  type AssistantMediaProviderStored,
} from "@/lib/assistant/media-config";
import { MEDIA_TEMPLATES } from "@/lib/media/seeds";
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
    quotaType: "credits",
    quotaLimit: 1_000_000,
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

  it("puts the generic OpenAI-compatible templates first", () => {
    const ids = Object.keys(MEDIA_TEMPLATES);
    expect(ids.slice(0, 5)).toEqual([
      "openai-images",
      "openai-images-edit",
      "openai-audio",
      "openai-video",
      "async-video",
    ]);
    expect(templateModels("openai-images")).toContainEqual({
      upstreamId: "gpt-image-1",
      capability: "image.generate",
    });
    expect(templateModels("openai-audio")).toContainEqual({
      upstreamId: "tts-1",
      capability: "audio.tts",
    });
    expect(MEDIA_TEMPLATES["openai-audio"].baseUrl).toBe("https://api.openai.com/v1");
  });

  it("derives template models with capabilities", () => {
    const image = templateModels("minimax-image");
    expect(image).toContainEqual({ upstreamId: "image-01-live", capability: "image.generate" });
    const speech = templateModels("minimax-speech");
    expect(speech).toContainEqual({ upstreamId: "speech-2.8-hd", capability: "audio.tts" });
    expect(speech).toContainEqual({ upstreamId: "asr-1.0", capability: "audio.stt" });
    const video = templateModels("minimax-video");
    expect(video).toContainEqual({ upstreamId: "MiniMax-H3", capability: "video.generate" });
    expect(templateSpecFor("minimax-video", "video.generate", "MiniMax-H3")?.transport.path).toBe(
      "/v2/video_generation",
    );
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

  it("supports account and gateway auth modes without reusing a vendor key", async () => {
    await login();
    const accountProvider = {
      id: "p-account",
      name: "本站媒体",
      authMode: "account" as const,
      templateId: "",
      baseUrl: "",
      models: [
        {
          id: "a1",
          name: "本站画图",
          upstreamId: "image-01",
          capability: "image.generate" as const,
          enabled: true,
        },
      ],
    };
    const savedAccount = await put(base({ mediaProviders: [accountProvider] }));
    expect(savedAccount.status).toBe(200);
    const accountJson = (await savedAccount.json()) as {
      data: { settings: { mediaProviders: Array<{ authMode: string; hasApiKey: boolean }> } };
    };
    expect(accountJson.data.settings.mediaProviders[0]).toMatchObject({
      authMode: "account",
      autoSelectAll: true,
      hasApiKey: false,
    });

    const gatewayNoKey = await put(
      base({
        mediaProviders: [
          { ...accountProvider, authMode: "gateway", apiKey: "" },
        ],
      }),
    );
    expect(gatewayNoKey.status).toBe(400);
    expect((await gatewayNoKey.json()).error.code).toBe("media_key_missing");

    const gatewaySaved = await put(
      base({
        mediaProviders: [
          { ...accountProvider, authMode: "gateway", apiKey: "sk-relay-test" },
        ],
      }),
    );
    expect(gatewaySaved.status).toBe(200);
    const gatewayJson = (await gatewaySaved.json()) as {
      data: { settings: { mediaProviders: Array<{ authMode: string; hasApiKey: boolean }> } };
    };
    expect(gatewayJson.data.settings.mediaProviders[0]).toMatchObject({
      authMode: "gateway",
      autoSelectAll: true,
      hasApiKey: true,
    });
    expect(JSON.stringify(gatewayJson.data.settings)).not.toContain("sk-relay-test");

    // Switching back to the vendor mode must not silently reuse the gateway key.
    const vendorNoKey = await put(
      base({
        mediaProviders: [
          { ...imageProvider, apiKey: "" },
        ],
      }),
    );
    expect(vendorNoKey.status).toBe(400);
    expect((await vendorNoKey.json()).error.code).toBe("media_key_missing");
  });

  it("allows an empty model list only for auto-select gateway providers", async () => {
    await login();
    const auto = await put(
      base({
        mediaProviders: [
          {
            id: "p-auto",
            name: "自动全选",
            authMode: "account",
            autoSelectAll: true,
            models: [],
          },
        ],
      }),
    );
    expect(auto.status).toBe(200);
    const autoJson = (await auto.json()) as {
      data: { settings: { mediaProviders: Array<{ autoSelectAll: boolean }> } };
    };
    expect(autoJson.data.settings.mediaProviders[0].autoSelectAll).toBe(true);

    const manual = await put(
      base({
        mediaProviders: [
          {
            id: "p-manual",
            name: "手动",
            authMode: "account",
            autoSelectAll: false,
            models: [],
          },
        ],
      }),
    );
    expect(manual.status).toBe(400);
    expect((await manual.json()).error.code).toBe("bad_media_config");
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
      authMode: "key",
      autoSelectAll: false,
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

  it("routes assistant media tools through gateway and account provider modes", async () => {
    const userId = await login();
    const user = await getUserById(userId);
    if (!user) throw new Error("no user");

    // Gateway-key provider: the tool calls this deployment with the stored key.
    const gatewayProvider: AssistantMediaProviderStored = {
      id: "p-gateway",
      name: "网关图片",
      authMode: "gateway",
      autoSelectAll: false,
      templateId: "",
      baseUrl: "",
      encryptedApiKey: encryptSecret("sk-relay-provider"),
      models: [
        {
          id: "g1",
          name: "网关画图",
          upstreamId: "image-01",
          capability: "image.generate",
          enabled: true,
        },
      ],
    };
    const seen: Array<{ url: string; auth: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push({
        url: String(input),
        auth: new Headers(init?.headers as HeadersInit).get("authorization") ?? "",
        body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
      });
      return new Response(
        JSON.stringify({ data: [{ url: "https://img.test/g.png" }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const gatewayResult = await executeTool(
      "generate_image",
      JSON.stringify({ model: "网关画图", prompt: "a cat" }),
      {
        user: { id: user.id, username: user.username, role: user.role, timezone: "utc" as const },
        assistantMedia: [gatewayProvider],
        gatewayBase: "https://relay.example.com",
      },
    );
    expect(gatewayResult.ok).toBe(true);
    expect(seen[0]?.url).toBe("https://relay.example.com/v1/images/generations");
    expect(seen[0]?.auth).toBe("Bearer sk-relay-provider");
    expect(seen[0]?.body.model).toBe("image-01");
    vi.unstubAllGlobals();

    // Image-edit models use the edit endpoint and multipart form on the gateway.
    const editProvider: AssistantMediaProviderStored = {
      id: "p-edit",
      name: "网关修图",
      authMode: "gateway",
      autoSelectAll: false,
      templateId: "",
      baseUrl: "",
      encryptedApiKey: encryptSecret("sk-relay-edit"),
      models: [
        {
          id: "e1",
          name: "网关修图",
          upstreamId: "gpt-image-1",
          capability: "image.edit",
          enabled: true,
        },
      ],
    };
    const editSeen: Array<{ url: string; isForm: boolean; imageName?: string }> = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body;
      const isForm = typeof FormData !== "undefined" && body instanceof FormData;
      editSeen.push({
        url: String(input),
        isForm,
        imageName: isForm ? (body.get("image") as File | null)?.name : undefined,
      });
      return new Response(
        JSON.stringify({ data: [{ url: "https://img.test/edit.png" }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const editResult = await executeTool(
      "generate_image",
      JSON.stringify({
        model: "网关修图",
        prompt: "make it blue",
        image: "data:image/png;base64,QUJDRA==",
      }),
      {
        user: { id: user.id, username: user.username, role: user.role, timezone: "utc" as const },
        assistantMedia: [editProvider],
        gatewayBase: "https://relay.example.com",
      },
    );
    expect(editResult.ok).toBe(true);
    expect(editSeen[0]?.url).toBe("https://relay.example.com/v1/images/edits");
    expect(editSeen[0]?.isForm).toBe(true);
    expect(editSeen[0]?.imageName).toBe("upload.png");
    vi.unstubAllGlobals();

    // Account-identity provider: the tool spends the account credential against
    // the deployment's configured media provider.
    await createMediaProvider({
      name: "站点图片",
      baseUrl: "https://api.minimax.test",
      apiKey: "vendor-site-key",
      models: { "image-01": { upstreamId: "image-01", pricePerItem: 1, enabled: true } },
      specs: [MINIMAX_IMAGE_SPEC as unknown as Record<string, unknown>],
    });
    const credential = await createAssistantCredential(user.id);
    await setAssistantCredentialEnabled(user.id, true);
    const accountProvider: AssistantMediaProviderStored = {
      id: "p-account",
      name: "本站图片",
      authMode: "account",
      autoSelectAll: false,
      templateId: "",
      baseUrl: "",
      encryptedApiKey: "",
      models: [
        {
          id: "a1",
          name: "本站画图",
          upstreamId: "image-01",
          capability: "image.generate",
          enabled: true,
        },
      ],
    };
    const accountSeen: Array<{ url: string; auth: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      accountSeen.push({
        url: String(input),
        auth: new Headers(init?.headers as HeadersInit).get("authorization") ?? "",
        body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
      });
      return new Response(
        JSON.stringify({ data: { image_urls: ["https://img.test/a.png"] }, metadata: { success_count: 1 } }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const accountResult = await executeTool(
      "generate_image",
      JSON.stringify({ model: "本站画图", prompt: "a cat" }),
      {
        user: { id: user.id, username: user.username, role: user.role, timezone: "utc" as const },
        account: { apiKey: credential.key, user },
        assistantMedia: [accountProvider],
        gatewayBase: "https://relay.example.com",
      },
    );
    expect(accountResult.ok).toBe(true);
    expect(accountSeen[0]?.url).toBe("https://api.minimax.test/v1/image_generation");
    expect(accountSeen[0]?.auth).toBe("Bearer vendor-site-key");
    expect(accountSeen[0]?.body.model).toBe("image-01");
    vi.unstubAllGlobals();
  });

  it("exposes media provider fields in the settings panel source", () => {
    const panel = read("src", "app", "(user)", "dashboard", "assistant", "AssistantSettingsPanel.tsx");
    expect(panel).toContain("<MediaProvidersEditor");
    expect(panel).toContain("<RealtimeSettingsFields");
    expect(panel).toContain("mediaProviders: mediaProvidersPayload");
    expect(panel).toContain("realtime: realtimePayload");
    // Four top-level groups, all folded by default.
    expect(panel).toContain('assistant.settings.group.text');
    expect(panel).toContain('assistant.settings.group.media');
    expect(panel).toContain('assistant.settings.group.realtime');
    expect(panel).toContain('assistant.settings.group.search');
    expect(panel).toMatch(/text: false,\s*media: false,\s*realtime: false,\s*search: false/);
    const editor = read("src", "app", "(user)", "dashboard", "assistant", "AssistantMediaSettings.tsx");
    expect(editor).toContain("enabled: model.enabled");
    expect(editor).toContain("value={model.name}");
    expect(editor).toContain("onClick={addProvider}");
    expect(editor).toContain("assistant.settings.media.addProvider");
    // Each provider folds; adding one opens only that provider.
    expect(editor).toContain("toggleProvider");
    expect(editor).toContain("hidden={!isOpen}");
    expect(editor).toContain("ASSISTANT_MEDIA_AUTH_MODES.map");
    expect(editor).toContain("assistant.settings.media.authMode");
    expect(editor).toContain("autoSelectAll");
    expect(editor).toContain("defaultGatewayMediaProviderDraft");
    expect(editor).toContain("syncAutoMediaProviders");
    expect(panel).toContain("defaultGatewayMediaProviderDraft");
    expect(panel).toContain("syncAutoMediaProviders");
    // Gateway modes take the gateway name and use the house model picker, not
    // a native datalist popup.
    expect(editor).toContain("gatewayName");
    expect(editor).toMatch(/name: gatewayName\.trim\(\)/);
    expect(editor).toContain("<ModelCombobox");
    expect(editor).not.toContain("<datalist");
    expect(editor).not.toContain("assistant.settings.media.gatewayModelsHint");
    expect(editor).not.toContain("assistant.settings.media.desc");
    expect(panel).toContain("gatewayName={gatewayName}");
    const page = read("src", "app", "(user)", "dashboard", "assistant", "page.tsx");
    expect(page).toContain("gatewayName={brand.name}");
    const realtimeSettings = read(
      "src",
      "app",
      "(user)",
      "dashboard",
      "assistant",
      "AssistantRealtimeSettings.tsx",
    );
    expect(realtimeSettings).toContain("assistant.settings.realtime.enabled");
    expect(realtimeSettings).toContain("<Switch");
    expect(realtimeSettings).not.toContain("assistant.settings.realtime.desc");
    expect(realtimeSettings).not.toContain("assistant.settings.realtime.modelHint");
    const voicePanel = read(
      "src",
      "app",
      "(user)",
      "dashboard",
      "assistant",
      "RealtimeVoicePanel.tsx",
    );
    expect(voicePanel).not.toContain("assistant.realtime.desc");
    expect(voicePanel).not.toContain("assistant.realtime.title");
    expect(voicePanel).not.toContain("assistant.realtime.ready");
    expect(voicePanel).toContain("assistant.realtime.recording");
    expect(voicePanel).toContain("assistant.realtime.micPermission");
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
    expect(realtimeConfigured({ enabled: false, mode: "account", model: "m" })).toBe(false);
    expect(realtimeConfigured({ mode: "gateway", model: "m", hasApiKey: false })).toBe(false);
    expect(realtimeConfigured({ mode: "gateway", model: "m", hasApiKey: true })).toBe(true);
    expect(realtimeConfigProblem({ mode: "custom", baseUrl: "not-a-url", model: "m" })).toMatch(/ws/);
    expect(realtimeConfigProblem({ mode: "custom", baseUrl: "wss://up.test/v1/realtime", model: "m" })).toBeNull();
    expect(realtimeConfigProblem({ mode: "gateway", model: "m", effectiveHasKey: false })).toMatch(/密钥/);
  });

  it("stores a disabled Realtime config and refuses turns while switched off", async () => {
    await login();
    const res = await put(
      base({
        realtime: { enabled: false, mode: "account", model: "rt-model" },
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      data: { settings: { realtime: { enabled: boolean; model: string } } };
    };
    expect(json.data.settings.realtime).toMatchObject({ enabled: false, model: "rt-model" });
    const turn = await POST_REALTIME(
      new Request("http://localhost/api/assistant/realtime", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "hi" }),
      }),
    );
    expect(turn.status).toBe(409);
    expect((await turn.json()).error.code).toBe("realtime_disabled");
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
