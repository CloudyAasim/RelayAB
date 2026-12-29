/**
 * tests/unit/plans-libretranslate-forward.test.ts
 *
 * Native LibreTranslate forwarding for an "other provider" of type
 * `libretranslate`: RelayAB key auth (header, query or LibreTranslate body
 * `api_key`), path/query/body/response passthrough, client key stripping and
 * upstream key injection, entitlement checks and plan usage accounting.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import { createApiKey } from "@/lib/db/keys";
import { createPlan, updatePlan } from "@/lib/db/plans";
import { listUsageByKey } from "@/lib/db/usage";
import { createProvider } from "@/lib/db/providers";
import { handleLibreTranslateRequest } from "@/lib/plans/libretranslate";
import { forwardLocalPlan } from "@/lib/plans/local";
import { findAccessibleLocalPlanForModel } from "@/lib/plans/access";
import { planProviderId } from "@/lib/plans/usage";
import type { User } from "@/lib/db/types";

interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: BodyInit | undefined;
}

function captureFetch(respond: () => Response) {
  const calls: Captured[] = [];
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => {
        headers[key.toLowerCase()] = value;
      });
    }
    calls.push({ url, method: init?.method ?? "GET", headers, body: init?.body ?? undefined });
    return respond();
  });
  vi.stubGlobal("fetch", mock);
  return { calls, mock };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function setup(opts: { withUpstreamKey?: boolean; allowed?: boolean } = {}) {
  const user = await createUser({
    username: "lt-" + Math.random().toString(36).slice(2, 7),
    password: "x",
    quotaType: "credits",
    quotaLimit: 100_000,
  });
  const plan = await createPlan({
    name: "LibreTranslate",
    kind: "local",
    localType: "libretranslate",
    baseUrl: "https://lt.test/prefix",
    ...(opts.withUpstreamKey === false ? {} : { apiKey: "upstream-secret" }),
  });
  const granted: User = { ...user, allowedPlans: opts.allowed === false ? [] : [plan.id] };
  if (opts.allowed !== false) {
    // Persist the grant so authenticateBearer's user lookup sees it.
    const { updateUser } = await import("@/lib/db/users");
    await updateUser(user.id, { allowedPlans: [plan.id] });
  }
  const created = await createApiKey({ userId: user.id, label: "relay" });
  return { user: granted, plan, key: created.key, plainKey: created.plainKey };
}

function ltRequest(
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: BodyInit } = {},
): Request {
  const method = init.method ?? (init.body ? "POST" : "GET");
  return new Request(`https://relay.test/api/libretranslate/${path}`, {
    method,
    headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...(init.headers ?? {}) },
    ...(init.body ? { body: init.body } : {}),
  });
}

describe("LibreTranslate native forwarding", () => {
  beforeEach(() => {
    __resetDbForTest();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("forwards /translate, strips the RelayAB key and injects the upstream key", async () => {
    const { plan, key, plainKey } = await setup();
    const { calls } = captureFetch(() => jsonResponse({ translatedText: "你好" }));

    const res = await handleLibreTranslateRequest(
      ltRequest("translate", {
        body: JSON.stringify({
          q: "Hello",
          source: "auto",
          target: "zh",
          format: "text",
          api_key: plainKey,
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ translatedText: "你好" });
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url).toBe("https://lt.test/prefix/translate?api_key=upstream-secret");
    expect(calls[0].url).not.toContain(plainKey);
    const sent = JSON.parse(String(calls[0].body)) as Record<string, unknown>;
    expect(sent).toEqual({
      q: "Hello",
      source: "auto",
      target: "zh",
      format: "text",
      api_key: "upstream-secret",
    });
    expect(calls[0].headers.authorization).toBeUndefined();

    // Successful request lands on the plan ledger with zero relay credits.
    await vi.waitFor(async () => {
      const logs = await listUsageByKey(key.id);
      expect(logs).toHaveLength(1);
      expect(logs[0].providerId).toBe(planProviderId(plan.id));
      expect(logs[0].creditsUsed).toBe(0);
      expect(logs[0].status).toBe("success");
      expect(logs[0].model).toBe("libretranslate");
    });
  });

  it("accepts the RelayAB key from Authorization for GET /languages", async () => {
    const { plainKey } = await setup();
    const { calls } = captureFetch(() => jsonResponse([{ code: "en", name: "English" }]));

    const res = await handleLibreTranslateRequest(
      ltRequest("languages", {
        method: "GET",
        headers: { authorization: `Bearer ${plainKey}` },
      }),
    );
    expect(res.status).toBe(200);
    expect(calls[0].url).toBe("https://lt.test/prefix/languages?api_key=upstream-secret");
    expect(calls[0].method).toBe("GET");
    expect(calls[0].body).toBeUndefined();
  });

  it("handles a RelayAB key in the query string and removes it upstream", async () => {
    const { plainKey } = await setup();
    const { calls } = captureFetch(() => jsonResponse({ translatedText: "hi" }));

    const req = new Request(
      `https://relay.test/api/libretranslate/translate?api_key=${encodeURIComponent(plainKey)}&target=en`,
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q: "你好" }) },
    );
    const res = await handleLibreTranslateRequest(req);
    expect(res.status).toBe(200);
    const target = new URL(calls[0].url);
    expect(target.searchParams.get("target")).toBe("en");
    expect(target.searchParams.get("api_key")).toBe("upstream-secret");
    expect(calls[0].url).not.toContain(plainKey);
  });

  it("replaces api_key in urlencoded form bodies and leaves other fields intact", async () => {
    const { plainKey } = await setup();
    const { calls } = captureFetch(() => jsonResponse({ translatedText: "ok" }));

    const form = new URLSearchParams({ q: "Hello", target: "es", api_key: plainKey });
    const res = await handleLibreTranslateRequest(
      ltRequest("translate", {
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      }),
    );
    expect(res.status).toBe(200);
    const out = new URLSearchParams(String(calls[0].body));
    expect(out.get("q")).toBe("Hello");
    expect(out.get("target")).toBe("es");
    expect(out.get("api_key")).toBe("upstream-secret");
    expect(String(calls[0].body)).not.toContain(plainKey);
  });

  it("rebuilds multipart bodies, replacing api_key and preserving fields", async () => {
    const { plainKey } = await setup();
    const { calls } = captureFetch(() => jsonResponse({ translatedText: "ok" }));

    const form = new FormData();
    form.append("q", "Hello");
    form.append("target", "zh");
    form.append("api_key", plainKey);
    const req = new Request("https://relay.test/api/libretranslate/translate", {
      method: "POST",
      body: form,
    });
    const res = await handleLibreTranslateRequest(req);
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("api_key=upstream-secret");
    expect(calls[0].body).toBeInstanceOf(FormData);
    const sent = calls[0].body as FormData;
    expect(sent.get("q")).toBe("Hello");
    expect(sent.get("target")).toBe("zh");
    expect(sent.get("api_key")).toBe("upstream-secret");
    expect(String(sent.get("api_key"))).not.toBe(plainKey);
  });

  it("drops the RelayAB key entirely when the upstream has no key configured", async () => {
    const { plainKey } = await setup({ withUpstreamKey: false });
    const { calls } = captureFetch(() => jsonResponse({ translatedText: "hi" }));

    const res = await handleLibreTranslateRequest(
      ltRequest("translate", {
        headers: { authorization: `Bearer ${plainKey}` },
        body: JSON.stringify({ q: "你好", target: "en", api_key: plainKey }),
      }),
    );
    expect(res.status).toBe(200);
    expect(calls[0].url).toBe("https://lt.test/prefix/translate");
    const sent = JSON.parse(String(calls[0].body)) as Record<string, unknown>;
    expect(sent).not.toHaveProperty("api_key");
    expect(String(calls[0].body)).not.toContain(plainKey);
  });

  it("supports a plan-bound key without an account grant", async () => {
    const { plan } = await setup({ allowed: false });
    const user = await createUser({ username: "plan-key-user", password: "x", quotaType: "credits", quotaLimit: 100_000 });
    const created = await createApiKey({ userId: user.id, label: "lt plan", planId: plan.id });
    const { calls } = captureFetch(() => jsonResponse({ translatedText: "ok" }));

    const res = await handleLibreTranslateRequest(
      ltRequest("translate", {
        headers: { authorization: `Bearer ${created.plainKey}` },
        body: JSON.stringify({ q: "hi", target: "zh" }),
      }),
    );
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
  });

  it("refuses a plan key bound to another plan", async () => {
    const provider = await createProvider({
      name: "DeepSeek",
      kind: "openai",
      baseUrl: "https://ds.test/v1",
      apiKey: "sk-ds",
      modelMapping: { "deepseek-chat": "deepseek-v3" },
    });
    const poolPlan = await createPlan({
      name: "pool",
      kind: "local",
      localModel: "translate-free",
      pool: [{ providerId: provider.id, model: "deepseek-chat" }],
    });
    const user = await createUser({ username: "other-plan-user", password: "x", quotaType: "credits", quotaLimit: 100_000 });
    const created = await createApiKey({ userId: user.id, label: "pool plan", planId: poolPlan.id });
    const { calls } = captureFetch(() => jsonResponse({}));

    const res = await handleLibreTranslateRequest(
      ltRequest("translate", {
        headers: { authorization: `Bearer ${created.plainKey}` },
        body: JSON.stringify({ q: "hi", target: "zh" }),
      }),
    );
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: string }).toHaveProperty("error");
    expect(calls).toHaveLength(0);
  });

  it("rejects missing/invalid keys and ungranted accounts", async () => {
    const { plainKey } = await setup({ allowed: false });
    const { calls } = captureFetch(() => jsonResponse({}));

    const missing = await handleLibreTranslateRequest(
      ltRequest("translate", { body: JSON.stringify({ q: "hi", target: "zh" }) }),
    );
    expect(missing.status).toBe(401);
    expect(await missing.json()).toHaveProperty("error", "Missing API key");

    const invalid = await handleLibreTranslateRequest(
      ltRequest("translate", {
        headers: { authorization: "Bearer sk-relay-not-a-real-key" },
        body: JSON.stringify({ q: "hi", target: "zh" }),
      }),
    );
    expect(invalid.status).toBe(401);

    const ungranted = await handleLibreTranslateRequest(
      ltRequest("translate", {
        headers: { authorization: `Bearer ${plainKey}` },
        body: JSON.stringify({ q: "hi", target: "zh" }),
      }),
    );
    expect(ungranted.status).toBe(403);
    expect(await ungranted.json()).toHaveProperty("error");
    expect(calls).toHaveLength(0);
  });

  it("returns 502 in LibreTranslate's error shape when upstream is unreachable", async () => {
    const { plainKey } = await setup();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")));

    const res = await handleLibreTranslateRequest(
      ltRequest("translate", {
        headers: { authorization: `Bearer ${plainKey}` },
        body: JSON.stringify({ q: "hi", target: "zh" }),
      }),
    );
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("ECONNREFUSED");
  });

  it("refuses a disabled service", async () => {
    const { plan, plainKey } = await setup();
    await updatePlan(plan.id, { enabled: false });
    const { calls } = captureFetch(() => jsonResponse({}));
    const res = await handleLibreTranslateRequest(
      ltRequest("translate", {
        headers: { authorization: `Bearer ${plainKey}` },
        body: JSON.stringify({ q: "hi", target: "zh" }),
      }),
    );
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it("does not expose a LibreTranslate plan on the chat-model surfaces", async () => {
    const { plan, user, plainKey } = await setup();
    expect(await findAccessibleLocalPlanForModel(user, "libretranslate")).toBeNull();
    const res = await forwardLocalPlan(
      new Request("https://relay.test/api/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${plainKey}`, "content-type": "application/json" },
        body: JSON.stringify({ model: "x", messages: [{ role: "user", content: "hi" }] }),
      }),
      plan,
      { id: "k", userId: user.id, planId: plan.id } as never,
    );
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("not_found");
  });
});
