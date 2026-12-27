/**
 * Assistant media providers.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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
import { GET, PUT } from "@/app/api/assistant/settings/route";
import { __resetAssistantRateLimitForTest } from "@/lib/assistant/rate-limit";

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

  it("exposes only the consolidated basic templates, generic ones first", () => {
    expect(Object.keys(MEDIA_TEMPLATES)).toEqual([
      "openai-image",
      "openai-audio",
      "openai-video",
      "async-video",
      "minimax",
    ]);
    const image = templateModels("openai-image");
    expect(image).toContainEqual({ upstreamId: "gpt-image-1", capability: "image.generate" });
    expect(image).toContainEqual({ upstreamId: "gpt-image-1", capability: "image.edit" });
    expect(image).toContainEqual({ upstreamId: "dall-e-2", capability: "image.edit" });
    expect(image).not.toContainEqual({ upstreamId: "dall-e-3", capability: "image.edit" });
    expect(templateModels("openai-audio")).toContainEqual({
      upstreamId: "tts-1",
      capability: "audio.tts",
    });
    expect(MEDIA_TEMPLATES["openai-audio"].baseUrl).toBe("https://api.openai.com/v1");
  });

  it("derives template models with capabilities, including one combined MiniMax template", () => {
    const image = templateModels("minimax");
    expect(image).toContainEqual({ upstreamId: "image-01-live", capability: "image.generate" });
    expect(image).toContainEqual({ upstreamId: "speech-2.8-hd", capability: "audio.tts" });
    expect(image).toContainEqual({ upstreamId: "asr-1.0", capability: "audio.stt" });
    expect(image).toContainEqual({ upstreamId: "MiniMax-H3", capability: "video.generate" });
    // A scoped video model must not inherit the Template's unscoped image spec.
    expect(image).not.toContainEqual({ upstreamId: "MiniMax-H3", capability: "image.generate" });
    expect(templateSpecFor("minimax", "video.generate", "MiniMax-H3")?.transport.path).toBe(
      "/v2/video_generation",
    );
  });

  it("keeps retired template ids resolving to their consolidated replacements", () => {
    expect(templateSpecFor("openai-images-edit", "image.edit", "gpt-image-1")?.transport.path).toBe(
      "/images/edits",
    );
    expect(templateModels("minimax-speech")).toContainEqual({
      upstreamId: "speech-2.8-hd",
      capability: "audio.tts",
    });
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
    expect(
      (body.data.settings.mediaProviders[0] as unknown as { templateId?: string }).templateId,
    ).toBe("minimax");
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
    expect(panel).toContain("mediaProviders: mediaProvidersPayload");
    // Three top-level groups, all folded by default.
    expect(panel).toContain('assistant.settings.group.text');
    expect(panel).toContain('assistant.settings.group.media');
    expect(panel).toContain('assistant.settings.group.search');
    expect(panel).toMatch(/text: false,\s*media: false,\s*search: false/);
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
  });
});
