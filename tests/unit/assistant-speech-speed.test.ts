/**
 * tests/unit/assistant-speech-speed.test.ts
 *
 * Speech rate (`speed`) end to end: the MiniMax template, the assistant's
 * `generate_speech` tool, the media tester's account route and the tester UI.
 *
 * The assistant used to be unable to honour "0.95 speed": its tool schema had
 * only model / input / voice, so the model correctly refused and sent the user
 * to curl. The vendor side already accepted the value — MiniMax's
 * `voice_setting.speed` — so the fix is to carry it through every surface that
 * speaks to TTS, and to stop sending the field at all when nobody asked for a
 * rate (`$ifPresent`) rather than relying on an `undefined` being dropped.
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
import type { User } from "@/lib/db/types";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";
import { __resetConfigForTest } from "@/lib/config";
import { toolDefinitions, executeTool } from "@/lib/assistant/tools";
import {
  createAssistantCredential,
  setAssistantCredentialEnabled,
} from "@/lib/db/assistant-keys";
import { createMediaProvider } from "@/lib/db/media-providers";
import { OPENAI_TTS_SPEC, MINIMAX_TTS_SPEC } from "@/lib/media/seeds";
import { __resetAssistantRateLimitForTest } from "@/lib/assistant/rate-limit";
import { POST as testMediaPost } from "@/app/api/assistant/test-media/route";
import { translate } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...parts: string[]): string => readFileSync(join(ROOT, ...parts), "utf-8");
const TESTER = read("src", "app", "(user)", "dashboard", "models", "MediaTester.tsx");
const MODELS_PAGE = read("src", "app", "(user)", "dashboard", "models", "page.tsx");

async function makeSpender(username: string): Promise<User> {
  const name = username.padEnd(3, "x");
  const user = await createUser({
    username: name,
    password: "correct horse battery",
    displayName: name,
    quotaType: "credits",
    quotaLimit: 1_000_000,
  });
  expect(user).not.toBeNull();
  return user!;
}

function speechTool(): { properties?: Record<string, unknown> } {
  const def = toolDefinitions(false, {}, "zh-CN").find((t) => t.function.name === "generate_speech");
  expect(def).toBeDefined();
  return (def!.function.parameters as { properties?: Record<string, unknown> });
}

describe("the MiniMax TTS template maps speed conditionally", () => {
  it("sends voice_setting.speed only when the caller passed a rate", () => {
    const setting = (MINIMAX_TTS_SPEC.request as Record<string, unknown>).voice_setting as Record<
      string,
      unknown
    >;
    expect(setting.speed).toEqual({ $ifPresent: { "$.speed": "$.speed" } });
    // The old bare mapping is what this replaces.
    expect(setting.speed).not.toBe("$.speed");
  });

  it("declares the range as metadata without hard-coding it into the engine", () => {
    expect(MINIMAX_TTS_SPEC.metadata?.speedRange).toEqual([0.5, 2]);
  });

  it("applies the same conditional mapping to the OpenAI-compatible template", () => {
    expect((OPENAI_TTS_SPEC.request as Record<string, unknown>).speed).toEqual({
      $ifPresent: { "$.speed": "$.speed" },
    });
  });
});

describe("generate_speech exposes speed to the assistant", () => {
  it("offers speed as a numeric parameter in both languages", () => {
    expect(speechTool().properties?.speed).toMatchObject({ type: "number" });
    for (const locale of ["zh-CN", "en"] as const) {
      const def = toolDefinitions(false, {}, locale).find((t) => t.function.name === "generate_speech");
      const props = (def!.function.parameters as { properties?: Record<string, { description?: string }> })
        .properties;
      expect(props?.speed?.description, locale).toBeTruthy();
      expect(props?.speed?.description, locale).not.toBe("generate_speech.speed");
    }
  });

  it("passes speed through to /v1/audio/speech on the key path, and omits it when absent", async () => {
    __resetDbForTest();
    const previous = process.env.RELAY_PUBLIC_URL;
    process.env.RELAY_PUBLIC_URL = "https://relay.example.com";
    __resetConfigForTest();

    const seen: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", async (_url: string | URL | Request, init?: RequestInit) => {
      seen.push(init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {});
      return new Response(Buffer.from("ID3 fake"), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    });

    const user = { id: "u-speed", username: "speed", role: "user" as const, timezone: "shanghai" as const };
    await executeTool(
      "generate_speech",
      JSON.stringify({ model: "speech-2.8-hd", input: "hello", voice: "Southern_Young_Man", speed: 0.95 }),
      { user, relayKey: "sk-relay-x" },
    );
    expect(seen[0]?.speed).toBe(0.95);
    expect(seen[0]?.voice).toBe("Southern_Young_Man");

    await executeTool(
      "generate_speech",
      JSON.stringify({ model: "speech-2.8-hd", input: "hello" }),
      { user, relayKey: "sk-relay-x" },
    );
    expect(seen[1]).not.toHaveProperty("speed");

    vi.unstubAllGlobals();
    __resetConfigForTest();
    if (previous === undefined) delete process.env.RELAY_PUBLIC_URL;
    else process.env.RELAY_PUBLIC_URL = previous;
  });

  it("refuses a speed that is not a usable number instead of sending it upstream", async () => {
    __resetDbForTest();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const user = { id: "u-speed2", username: "speed", role: "user" as const, timezone: "shanghai" as const };

    for (const bad of [0, 0.1, 4.5, 10, "0.95"]) {
      const result = await executeTool(
        "generate_speech",
        JSON.stringify({ model: "speech-2.8-hd", input: "hello", speed: bad }),
        { user, relayKey: "sk-relay-x" },
      );
      expect(result.ok, `speed=${JSON.stringify(bad)}`).toBe(false);
      expect(result.content).not.toBe("speedOutOfRange");
    }
    expect(fetchMock).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  it("reaches voice_setting.speed upstream on the account path", async () => {
    __resetDbForTest();
    const user = await makeSpender("spd");
    await createMediaProvider({
      name: "MiniMax Speech",
      baseUrl: "https://api.minimax.test",
      apiKey: "vendor-key",
      models: { "speech-2.8-hd": { upstreamId: "speech-2.8-hd", pricePerItem: 1, enabled: true } },
      specs: [MINIMAX_TTS_SPEC as unknown as Record<string, unknown>],
    });
    const credential = await createAssistantCredential(user.id);
    await setAssistantCredentialEnabled(user.id, true);

    const seen: Array<Record<string, unknown>> = [];
    const audio = Buffer.from("ID3 synthesised speech").toString("hex");
    vi.stubGlobal("fetch", async (_url: string | URL | Request, init?: RequestInit) => {
      seen.push(init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {});
      return new Response(
        JSON.stringify({ data: { audio }, base_resp: { status_code: 0, status_msg: "success" } }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const ctx = {
      user: { id: user.id, username: user.username, role: user.role, timezone: "shanghai" as const },
      account: { apiKey: credential.key, user: (await getUserById(user.id))! },
      gatewayBase: "https://relay.example.com",
    };

    const withSpeed = await executeTool(
      "generate_speech",
      JSON.stringify({ model: "speech-2.8-hd", input: "hello", voice: "Southern_Young_Man", speed: 0.95 }),
      ctx,
    );
    expect(withSpeed.ok).toBe(true);
    expect((seen[0]?.voice_setting as Record<string, unknown>)?.speed).toBe(0.95);

    const withoutSpeed = await executeTool(
      "generate_speech",
      JSON.stringify({ model: "speech-2.8-hd", input: "hello" }),
      ctx,
    );
    expect(withoutSpeed.ok).toBe(true);
    expect(seen[1]?.voice_setting).toBeDefined();
    expect(seen[1]?.voice_setting).not.toHaveProperty("speed");

    vi.unstubAllGlobals();
  });
});

describe("the media tester and its account route carry speed", () => {
  beforeEach(() => {
    __resetDbForTest();
    __resetAssistantRateLimitForTest();
    __resetConfigForTest();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    currentStore = null;
  });

  async function signInReadyToSpend(): Promise<User> {
    const user = await makeSpender("tsts");
    const store = new InMemoryCookieStore();
    const session = await getSessionFromStore(store);
    session.userId = user.id;
    session.username = user.username;
    session.role = "user";
    await session.save();
    currentStore = store;
    await createAssistantCredential(user.id);
    await setAssistantCredentialEnabled(user.id, true);
    await createMediaProvider({
      name: "MiniMax Speech",
      baseUrl: "https://api.minimax.test",
      apiKey: "vendor-key",
      models: { "speech-2.8-hd": { upstreamId: "speech-2.8-hd", pricePerItem: 1, enabled: true } },
      specs: [MINIMAX_TTS_SPEC as unknown as Record<string, unknown>],
    });
    return user;
  }

  function ttsRequest(body: Record<string, unknown>): Request {
    return new Request("https://api.example/api/assistant/test-media", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ capability: "audio.tts", model: "speech-2.8-hd", prompt: "你好", ...body }),
    });
  }

  it("forwards speed from the tester's account path into voice_setting.speed", async () => {
    await signInReadyToSpend();
    const seen: Array<Record<string, unknown>> = [];
    const audio = Buffer.from("ID3 test speech").toString("hex");
    vi.stubGlobal("fetch", async (_url: string | URL | Request, init?: RequestInit) => {
      seen.push(init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {});
      return new Response(
        JSON.stringify({ data: { audio }, base_resp: { status_code: 0, status_msg: "success" } }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const withSpeed = await testMediaPost(ttsRequest({ voice: "Southern_Young_Man", speed: 0.95 }));
    expect(withSpeed.status).toBe(200);
    expect(withSpeed.headers.get("content-type")).toMatch(/^audio\//);
    expect((seen[0]?.voice_setting as Record<string, unknown>)?.speed).toBe(0.95);

    const withoutSpeed = await testMediaPost(ttsRequest({ voice: "Southern_Young_Man" }));
    expect(withoutSpeed.status).toBe(200);
    expect(seen[1]?.voice_setting).not.toHaveProperty("speed");
  });

  it("rejects an out-of-range speed at the route instead of synthesising at another rate", async () => {
    await signInReadyToSpend();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    for (const bad of [0, 5, 0.1]) {
      const res = await testMediaPost(ttsRequest({ speed: bad }));
      expect(res.status, `speed=${bad}`).toBe(400);
    }
    // A string is not a number: coercing it would be inventing a rate.
    const asString = await testMediaPost(ttsRequest({ speed: "0.95" }));
    expect(asString.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("exposes the speed field on the tester and sends it on both credential paths", () => {
    expect(TESTER).toContain("labels.speed");
    expect(TESTER).toContain('type="number"');
    expect(TESTER).toContain("speedValue");
    // Account path body, key path body.
    expect(TESTER).toMatch(/capability === "audio\.tts" && speedValue !== undefined/);
    expect(TESTER).toMatch(/speedValue !== undefined \? \{ speed: speedValue \}/);
    expect(TESTER).toContain("Number.isFinite(parsedSpeed)");
    expect(MODELS_PAGE).toContain('t("dashboard.models.media.speed")');
    expect(MODELS_PAGE).toContain('t("dashboard.models.media.speedHint")');
    expect(translate("zh-CN", "dashboard.models.media.speed")).toBe("语速");
    expect(translate("en", "dashboard.models.media.speed")).toBe("Speed");
    expect(translate("zh-CN", "dashboard.models.media.speedHint")).not.toBe(
      "dashboard.models.media.speedHint",
    );
  });
});
