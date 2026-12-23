/**
 * Local plans ("其它服务商") are models an account can be granted through
 * `allowedPlans`. They must be visible in `/v1/models` and the console
 * catalogue for that account, and callable through an ordinary relay key —
 * not only through a key bound to the plan.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser, getUserById } from "@/lib/db/users";
import { createProvider } from "@/lib/db/providers";
import { createApiKey } from "@/lib/db/keys";
import { createPlan } from "@/lib/db/plans";
import { listUsageByKey } from "@/lib/db/usage";
import { planProviderId } from "@/lib/plans/usage";
import { resetPoolRotation } from "@/lib/plans/pool";
import { GET as openaiModels } from "@/app/api/v1/models/route";
import { GET as anthropicModels } from "@/app/api/anthropic/v1/models/route";
import { POST as chatCompletions } from "@/app/api/v1/chat/completions/route";
import { handleAnthropicMessages } from "@/lib/proxy/anthropic-route";
import { proxyChatCompletion } from "@/lib/proxy/chat";
import { buildModelCatalog } from "@/lib/docs/catalog";

interface Call {
  url: string;
  body: Record<string, unknown>;
  headers: Record<string, string>;
}

function chatResponse(model: string): Response {
  return new Response(
    JSON.stringify({
      id: "chatcmpl-1",
      object: "chat.completion",
      created: 1,
      model,
      choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

function anthropicResponse(model: string): Response {
  return new Response(
    JSON.stringify({
      id: "msg_1",
      type: "message",
      role: "assistant",
      content: [{ type: "text", text: "ok" }],
      model,
      stop_reason: "end_turn",
      usage: { input_tokens: 7, output_tokens: 3 },
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

function captureFetch(respond: (call: Call) => Response): Call[] {
  const calls: Call[] = [];
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    if (init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)) {
      for (const [k, v] of Object.entries(init.headers as Record<string, string>)) {
        headers[k.toLowerCase()] = String(v);
      }
    }
    const body =
      typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    const call = { url, body, headers };
    calls.push(call);
    return respond(call);
  });
  vi.stubGlobal("fetch", mock);
  return calls;
}

async function seed(opts: { grantPlans?: boolean } = {}) {
  const provider = await createProvider({
    name: "DeepSeek",
    kind: "openai",
    baseUrl: "https://ds.test/v1",
    apiKey: "sk-ds",
    modelMapping: { "deepseek-chat": "deepseek-v3" },
  });
  const claude = await createProvider({
    name: "Claude",
    kind: "anthropic",
    baseUrl: "https://claude.test",
    apiKey: "sk-ant",
    modelMapping: { "claude-client": "claude-3-5-sonnet" },
  });
  const plan = await createPlan({
    name: "翻译",
    kind: "local",
    localModel: "web-translate",
    pool: [{ providerId: provider.id, model: "deepseek-chat" }],
  });
  const antPlan = await createPlan({
    name: "翻译（Claude）",
    kind: "local",
    localModel: "claude-translate",
    pool: [{ providerId: claude.id, model: "claude-client" }],
  });
  const user = await createUser({
    username: "local-plan-user-" + Math.random().toString(36).slice(2, 6),
    password: "x",
    quotaType: "credits",
    quotaLimit: 1000,
    allowedModels: null,
    allowedPlans: opts.grantPlans ? [plan.id, antPlan.id] : [],
  });
  const key = await createApiKey({ userId: user.id, label: "ordinary" });
  return { provider, claude, plan, antPlan, user, key };
}

function getRequest(path: string, key: string): Request {
  return new Request(`http://localhost:3000${path}`, {
    headers: { Authorization: `Bearer ${key}` },
  });
}

function postRequest(path: string, key: string, body: unknown): Request {
  return new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("local plan models through an ordinary key", () => {
  beforeEach(() => {
    __resetDbForTest();
    resetPoolRotation();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lists granted local plan models on both model catalogue surfaces", async () => {
    const { key } = await seed({ grantPlans: true });
    captureFetch(() => chatResponse("x"));

    const openai = await openaiModels(getRequest("/v1/models", key.plainKey));
    expect(openai.status).toBe(200);
    const openaiBody = (await openai.json()) as { data: Array<{ id: string }> };
    expect(openaiBody.data.map((m) => m.id).sort()).toEqual([
      "claude-client",
      "claude-translate",
      "deepseek-chat",
      "web-translate",
    ]);

    const anthropic = await anthropicModels(getRequest("/anthropic/v1/models", key.plainKey));
    expect(anthropic.status).toBe(200);
    const anthropicBody = (await anthropic.json()) as { data: Array<{ id: string }> };
    expect(anthropicBody.data.map((m) => m.id).sort()).toEqual([
      "claude-client",
      "claude-translate",
      "deepseek-chat",
      "web-translate",
    ]);
  });

  it("does not list local plan models the account was not granted", async () => {
    const { key } = await seed({ grantPlans: false });
    const openai = await openaiModels(getRequest("/v1/models", key.plainKey));
    const body = (await openai.json()) as { data: Array<{ id: string }> };
    expect(body.data.map((m) => m.id).sort()).toEqual(["claude-client", "deepseek-chat"]);
  });

  it("keeps the plan key catalogue scoped to its own plan model", async () => {
    const { user, plan } = await seed({ grantPlans: true });
    const planKey = await createApiKey({ userId: user.id, label: "plan", planId: plan.id });
    const res = await openaiModels(getRequest("/v1/models", planKey.plainKey));
    const body = (await res.json()) as { data: Array<{ id: string }> };
    expect(body.data.map((m) => m.id)).toEqual(["web-translate"]);
  });

  it("includes granted local plans in the console model catalogue with planId", async () => {
    const { plan } = await seed({ grantPlans: true });
    const scoped = await buildModelCatalog({ allowedPlanIds: [plan.id] });
    const model = scoped.models.find((m) => m.id === "web-translate");
    expect(model?.planId).toBe(plan.id);
    expect(model?.provider).toBe("翻译");
    expect(scoped.models.some((m) => m.id === "claude-translate")).toBe(false);

    const unscoped = await buildModelCatalog();
    expect(unscoped.models.some((m) => m.id === "web-translate")).toBe(true);
    expect(unscoped.models.some((m) => m.id === "claude-translate")).toBe(true);

    const none = await buildModelCatalog({ allowedPlanIds: [] });
    expect(none.models.some((m) => m.id === "web-translate")).toBe(false);
  });

  it("routes an ordinary key calling a local plan model on /v1/chat/completions", async () => {
    const { plan, user, key } = await seed({ grantPlans: true });
    const calls = captureFetch((call) => chatResponse(String(call.body.model)));

    const res = await chatCompletions(
      postRequest("/api/v1/chat/completions", key.plainKey, {
        model: "web-translate",
        messages: [{ role: "user", content: "hello" }],
      }),
    );
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://ds.test/v1/chat/completions");
    expect(calls[0].body.model).toBe("deepseek-v3");

    const logs = await listUsageByKey(key.key.id);
    expect(logs).toHaveLength(1);
    expect(logs[0].providerId).toBe(planProviderId(plan.id));
    expect(logs[0].creditsUsed).toBe(0);
    expect((await getUserById(user.id))!.quotaUsed).toBe(0);
  });

  it("does not route local plan models for an account without the grant", async () => {
    const { key } = await seed({ grantPlans: false });
    const calls = captureFetch(() => chatResponse("x"));
    const res = await chatCompletions(
      postRequest("/api/v1/chat/completions", key.plainKey, {
        model: "web-translate",
        messages: [{ role: "user", content: "hello" }],
      }),
    );
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("routes an ordinary key calling a local plan model on /anthropic/v1/messages", async () => {
    const { antPlan, user, key } = await seed({ grantPlans: true });
    const calls = captureFetch((call) => anthropicResponse(String(call.body.model)));

    const res = await handleAnthropicMessages(
      postRequest("/api/anthropic/v1/messages", key.plainKey, {
        model: "claude-translate",
        max_tokens: 20,
        messages: [{ role: "user", content: "hi" }],
      }),
    );
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://claude.test/v1/messages");
    expect(calls[0].body.model).toBe("claude-3-5-sonnet");

    const logs = await listUsageByKey(key.key.id);
    expect(logs).toHaveLength(1);
    expect(logs[0].providerId).toBe(planProviderId(antPlan.id));
    expect(logs[0].creditsUsed).toBe(0);
    expect((await getUserById(user.id))!.quotaUsed).toBe(0);
  });

  it("routes the assistant's direct proxy call to the plan pool", async () => {
    const { plan, user, key } = await seed({ grantPlans: true });
    const calls = captureFetch((call) => chatResponse(String(call.body.model)));

    const result = await proxyChatCompletion({
      req: {
        model: "web-translate",
        messages: [{ role: "user", content: "hello" }],
      } as never,
      apiKey: key.key,
      user,
    });
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://ds.test/v1/chat/completions");
    expect(calls[0].body.model).toBe("deepseek-v3");

    const logs = await listUsageByKey(key.key.id);
    expect(logs).toHaveLength(1);
    expect(logs[0].providerId).toBe(planProviderId(plan.id));
    expect(logs[0].creditsUsed).toBe(0);
  });
});
