/**
 * tests/unit/plans-local-forward.test.ts
 *
 * A local plan end to end through `forwardIfPlanKey`: the client calls the
 * plan's own model name, the gateway picks a pool entry, rewrites the model to
 * that entry's client model and calls that entry's provider — rotating across
 * the pool, including two providers serving the *same* client model — and
 * records the tokens on the plan's ledger without touching the owner's quota.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser, getUserById } from "@/lib/db/users";
import { createProvider, updateProvider } from "@/lib/db/providers";
import { createApiKey } from "@/lib/db/keys";
import { createPlan } from "@/lib/db/plans";
import { listUsageByKey } from "@/lib/db/usage";
import { forwardIfPlanKey } from "@/lib/plans/forward";
import { resetPoolRotation } from "@/lib/plans/pool";
import { readPlanQuota } from "@/lib/plans/quota";
import { planProviderId } from "@/lib/plans/usage";
import { checkKeyStatus } from "@/lib/auth/apikey";
import { shouldRejectBeforeRequest } from "@/lib/quota/calculator";
import type { ApiKey, User } from "@/lib/db/types";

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

interface Call {
  url: string;
  body: Record<string, unknown>;
  headers: Record<string, string>;
}

function captureFetch(respond: (call: Call) => Response) {
  const calls: Call[] = [];
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    if (init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)) {
      for (const [k, v] of Object.entries(init.headers as Record<string, string>)) {
        headers[k.toLowerCase()] = String(v);
      }
    }
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    const call = { url, body, headers };
    calls.push(call);
    return respond(call);
  });
  vi.stubGlobal("fetch", mock);
  return { calls, mock };
}

async function setupChatPool(opts: { secondEnabled?: boolean } = {}) {
  const user = await createUser({
    username: "local-" + Math.random().toString(36).slice(2, 7),
    password: "x",
    quotaType: "credits",
    quotaLimit: 1000,
  });
  const first = await createProvider({
    name: "DeepSeek",
    kind: "openai",
    baseUrl: "https://deepseek.test/v1",
    apiKey: "sk-ds",
    modelMapping: { "deepseek-chat": "deepseek-v3" },
  });
  const second = await createProvider({
    name: "GLM",
    kind: "openai",
    baseUrl: "https://glm.test/v1",
    apiKey: "sk-glm",
    modelMapping: { "deepseek-chat": "glm-4" },
    enabled: opts.secondEnabled ?? true,
  });
  const plan = await createPlan({
    name: "网页翻译",
    kind: "local",
    localModel: "web-translate",
    pool: [
      { providerId: first.id, model: "deepseek-chat" },
      { providerId: second.id, model: "deepseek-chat" },
    ],
  });
  const created = await createApiKey({ userId: user.id, label: "plan key", planId: plan.id });
  return { user, first, second, plan, key: created.key };
}

function chatRequest(body: unknown, path = "/api/v1/chat/completions"): Request {
  return new Request(`https://relay.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const CHAT_BODY = {
  model: "web-translate",
  messages: [{ role: "user", content: "hello" }],
};

describe("local plan forwarding", () => {
  beforeEach(() => {
    __resetDbForTest();
    resetPoolRotation();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rotates across two providers serving the same client model", async () => {
    const { user, plan, key } = await setupChatPool();
    const { calls } = captureFetch((call) => chatResponse(String(call.body.model)));

    for (let i = 0; i < 4; i++) {
      const res = await forwardIfPlanKey(chatRequest(CHAT_BODY), key);
      expect(res!.status).toBe(200);
      const json = (await res!.json()) as { choices: Array<{ message: { content: string } }> };
      expect(json.choices[0].message.content).toBe("ok");
    }

    expect(calls.map((c) => c.url)).toEqual([
      "https://deepseek.test/v1/chat/completions",
      "https://glm.test/v1/chat/completions",
      "https://deepseek.test/v1/chat/completions",
      "https://glm.test/v1/chat/completions",
    ]);
    expect(calls.map((c) => c.headers.authorization)).toEqual([
      "Bearer sk-ds",
      "Bearer sk-glm",
      "Bearer sk-ds",
      "Bearer sk-glm",
    ]);
    // Each provider receives its own upstream model id for the shared client
    // model, never the plan's public name.
    expect(calls.map((c) => c.body.model)).toEqual([
      "deepseek-v3",
      "glm-4",
      "deepseek-v3",
      "glm-4",
    ]);

    // Tokens land on the plan's ledger; the owner's relay balance is untouched.
    const logs = await listUsageByKey(key.id);
    expect(logs).toHaveLength(4);
    for (const log of logs) {
      expect(log.providerId).toBe(planProviderId(plan.id));
      expect(log.creditsUsed).toBe(0);
      expect(log.status).toBe("success");
      expect(log.model).toBe("deepseek-chat");
    }
    expect(logs.map((l) => l.upstreamModel).sort()).toEqual([
      "deepseek-v3",
      "deepseek-v3",
      "glm-4",
      "glm-4",
    ]);
    expect((await getUserById(user.id))!.quotaUsed).toBe(0);
  });

  it("skips a disabled provider and keeps serving through the other", async () => {
    const { second, key } = await setupChatPool({ secondEnabled: false });
    const { calls } = captureFetch((call) => chatResponse(String(call.body.model)));

    for (let i = 0; i < 2; i++) {
      const res = await forwardIfPlanKey(chatRequest(CHAT_BODY), key);
      expect(res!.status).toBe(200);
    }
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.url.startsWith("https://deepseek.test/"))).toBe(true);
    expect(second.enabled).toBe(false);
  });

  it("answers 503 plan_unavailable when no pool provider is available", async () => {
    const { first, second, key } = await setupChatPool();
    // Both providers switched off at the source.
    await updateProvider(first.id, { enabled: false });
    await updateProvider(second.id, { enabled: false });
    const { calls } = captureFetch(() => chatResponse("x"));

    const res = await forwardIfPlanKey(chatRequest(CHAT_BODY), key);
    expect(res!.status).toBe(503);
    const json = (await res!.json()) as { error: { code: string } };
    expect(json.error.code).toBe("plan_unavailable");
    expect(calls).toHaveLength(0);
  });

  it("refuses a model other than the plan's own", async () => {
    const { key } = await setupChatPool();
    const { calls } = captureFetch(() => chatResponse("x"));

    const res = await forwardIfPlanKey(
      chatRequest({ ...CHAT_BODY, model: "gpt-4o" }),
      key,
    );
    expect(res!.status).toBe(400);
    const json = (await res!.json()) as { error: { code: string } };
    expect(json.error.code).toBe("model_not_mapped");
    expect(calls).toHaveLength(0);
  });

  it("returns 404 for a path a local plan does not serve", async () => {
    const { key } = await setupChatPool();
    const { calls } = captureFetch(() => chatResponse("x"));

    const res = await forwardIfPlanKey(chatRequest(CHAT_BODY, "/api/v1/files"), key);
    expect(res!.status).toBe(404);
    expect(calls).toHaveLength(0);
  });

  it("lists the plan's model name on both catalogue surfaces", async () => {
    const { key } = await setupChatPool();
    const { calls } = captureFetch(() => chatResponse("x"));

    const openai = await forwardIfPlanKey(new Request("https://relay.test/api/v1/models"), key);
    expect(openai!.status).toBe(200);
    const openaiJson = (await openai!.json()) as {
      object: string;
      data: Array<{ id: string; object: string }>;
    };
    expect(openaiJson.object).toBe("list");
    expect(openaiJson.data.map((m) => m.id)).toEqual(["web-translate"]);
    expect(openaiJson.data[0].object).toBe("model");

    const anthropic = await forwardIfPlanKey(
      new Request("https://relay.test/api/anthropic/v1/models"),
      key,
    );
    expect(anthropic!.status).toBe(200);
    const anthropicJson = (await anthropic!.json()) as {
      data: Array<{ id: string; type: string }>;
      has_more: boolean;
      first_id: string | null;
    };
    expect(anthropicJson.data.map((m) => m.id)).toEqual(["web-translate"]);
    expect(anthropicJson.has_more).toBe(false);
    expect(anthropicJson.first_id).toBe("web-translate");
    expect(calls).toHaveLength(0);
  });

  it("serves the Anthropic surface through a native Anthropic provider", async () => {
    const user = await createUser({
      username: "local-ant-" + Math.random().toString(36).slice(2, 7),
      password: "x",
      quotaType: "credits",
      quotaLimit: 1000,
    });
    const claude = await createProvider({
      name: "Claude",
      kind: "anthropic",
      baseUrl: "https://claude.test",
      apiKey: "sk-ant-test",
      modelMapping: { "claude-client": "claude-3-5-sonnet" },
    });
    const plan = await createPlan({
      name: "翻译",
      kind: "local",
      localModel: "web-translate",
      pool: [{ providerId: claude.id, model: "claude-client" }],
    });
    const created = await createApiKey({ userId: user.id, label: "k", planId: plan.id });
    const { calls } = captureFetch((call) => anthropicResponse(String(call.body.model)));

    const res = await forwardIfPlanKey(
      chatRequest(
        {
          model: "web-translate",
          max_tokens: 20,
          messages: [{ role: "user", content: "hi" }],
        },
        "/api/anthropic/v1/messages",
      ),
      created.key,
    );
    expect(res!.status).toBe(200);
    const json = (await res!.json()) as { content: Array<{ text: string }> };
    expect(json.content[0].text).toBe("ok");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://claude.test/v1/messages");
    expect(calls[0].headers["x-api-key"]).toBe("sk-ant-test");
    expect(calls[0].body.model).toBe("claude-3-5-sonnet");

    const logs = await listUsageByKey(created.key.id);
    expect(logs).toHaveLength(1);
    expect(logs[0].providerId).toBe(planProviderId(plan.id));
    expect(logs[0].creditsUsed).toBe(0);
    expect((await getUserById(user.id))!.quotaUsed).toBe(0);
  });

  it("keeps the chosen provider through the Chat-to-Anthropic pivot", async () => {
    // Two providers map the same client model. The chat provider is listed
    // first, so a pivot that re-resolved the model instead of using the pool's
    // choice would call the wrong one.
    const user = await createUser({
      username: "local-pivot-" + Math.random().toString(36).slice(2, 7),
      password: "x",
      quotaType: "credits",
      quotaLimit: 1000,
    });
    await createProvider({
      name: "Chatty",
      kind: "openai",
      baseUrl: "https://chatty.test/v1",
      apiKey: "sk-chatty",
      modelMapping: { "shared-model": "chatty-upstream" },
      priority: 0,
    });
    const claude = await createProvider({
      name: "Claude",
      kind: "anthropic",
      baseUrl: "https://claude.test",
      apiKey: "sk-ant-test",
      modelMapping: { "shared-model": "claude-upstream" },
      // Preset mode with Anthropic declared: a Chat client reaches this
      // Anthropic vendor by translation.
      protocolMode: "preset",
      upstreamDialects: ["anthropic"],
      priority: 5,
    });
    const plan = await createPlan({
      name: "翻译",
      kind: "local",
      localModel: "web-translate",
      pool: [{ providerId: claude.id, model: "shared-model" }],
    });
    const created = await createApiKey({ userId: user.id, label: "k", planId: plan.id });
    const { calls } = captureFetch((call) => anthropicResponse(String(call.body.model)));

    const res = await forwardIfPlanKey(chatRequest(CHAT_BODY), created.key);
    expect(res!.status).toBe(200);
    const json = (await res!.json()) as { choices: Array<{ message: { content: string } }> };
    expect(json.choices[0].message.content).toBe("ok");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://claude.test/v1/messages");
    expect(calls[0].body.model).toBe("claude-upstream");

    const logs = await listUsageByKey(created.key.id);
    expect(logs).toHaveLength(1);
    expect(logs[0].providerId).toBe(planProviderId(plan.id));
    expect(logs[0].creditsUsed).toBe(0);
  });

  it("does not probe a vendor for a local plan's quota", async () => {
    const { plan } = await setupChatPool();
    const mock = vi.fn(() => {
      throw new Error("must not fetch");
    });
    vi.stubGlobal("fetch", mock);
    const quota = await readPlanQuota(plan);
    expect(quota.ok).toBe(true);
    expect(quota.windows).toEqual([]);
    expect(mock).not.toHaveBeenCalled();
  });

  it("lets a plan key through the internal checks for the plan's own model name", async () => {
    const { user, key } = await setupChatPool();
    const spent: User = { ...user, quotaUsed: user.quotaLimit };
    const ordinary: ApiKey = { ...key, planId: null };

    // With allowPlanKey (the local plan path) the custom model name passes and
    // the spent relay balance does not block the call.
    expect(
      checkKeyStatus({
        key,
        user: spent,
        requestedModel: "web-translate",
        allowPlanKey: true,
      }).ok,
    ).toBe(true);
    expect(shouldRejectBeforeRequest(spent, key)).toBe(false);

    // Without it, a plan key is still refused outside the plan surfaces.
    expect(
      checkKeyStatus({ key, user, requestedModel: "web-translate" }).reason,
    ).toBe("plan_key_wrong_surface");

    // An ordinary key keeps the relay rules.
    expect(shouldRejectBeforeRequest(spent, ordinary)).toEqual({
      reason: "quota_exceeded_credits",
    });
    expect(
      checkKeyStatus({
        key: ordinary,
        user: spent,
        requestedModel: "web-translate",
        allowPlanKey: true,
      }).reason,
    ).toBe("quota_exceeded_credits");
  });
});
