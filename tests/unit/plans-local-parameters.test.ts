/**
 * A local plan ("其它服务商") may force request parameters so a translation
 * service stays fast: thinking off, a low effort, a temperature, a token cap.
 * Those values must reach the upstream on every path through the plan, while
 * the request fields themselves (`model`, `messages`, `stream`) stay the
 * client's.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import { createProvider } from "@/lib/db/providers";
import { createApiKey } from "@/lib/db/keys";
import { createPlan, getPlanById, updatePlan } from "@/lib/db/plans";
import { run } from "@/lib/db/sqlite";
import { resetPoolRotation } from "@/lib/plans/pool";
import { forwardIfPlanKey } from "@/lib/plans/forward";
import {
  applyLocalPlanParameters,
  buildLocalPlanParameters,
  normalizeLocalPlanParameters,
  readLocalPlanParameterDraft,
} from "@/lib/plans/parameters";
import { proxyChatCompletion } from "@/lib/proxy/chat";
import type { PlanPoolEntry } from "@/lib/plans/types";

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

async function seedChatPlan(parameters: Record<string, unknown>, grantPlans = false) {
  const provider = await createProvider({
    name: "DeepSeek",
    kind: "openai",
    baseUrl: "https://ds.test/v1",
    apiKey: "sk-ds",
    modelMapping: { "deepseek-chat": "deepseek-v3" },
  });
  const plan = await createPlan({
    name: "翻译",
    kind: "local",
    localType: "translation",
    localModel: "web-translate",
    pool: [{ providerId: provider.id, model: "deepseek-chat", parameters }],
  });
  const user = await createUser({
    username: "local-param-" + Math.random().toString(36).slice(2, 6),
    password: "x",
    quotaType: "credits",
    quotaLimit: 1000,
    allowedModels: null,
    allowedPlans: grantPlans ? [plan.id] : [],
  });
  const planKey = await createApiKey({ userId: user.id, label: "plan", planId: plan.id });
  const ordinaryKey = await createApiKey({ userId: user.id, label: "ordinary" });
  return { provider, plan, user, planKey, ordinaryKey };
}

function post(path: string, body: unknown): Request {
  return new Request(`https://relay.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("local plan forced parameters", () => {
  beforeEach(() => {
    __resetDbForTest();
    resetPoolRotation();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("forces thinking level, switch, temperature and token cap over the client body", async () => {
    const { planKey } = await seedChatPlan({
      reasoning_effort: "low",
      thinking: { type: "disabled" },
      temperature: 0.1,
      top_p: 0.9,
      max_tokens: 512,
      extra_body: { thinking: { type: "disabled" } },
    });
    const calls = captureFetch((call) => chatResponse(String(call.body.model)));

    const res = await forwardIfPlanKey(
      post("/api/v1/chat/completions", {
        model: "web-translate",
        messages: [{ role: "user", content: "hello" }],
        reasoning_effort: "high",
        temperature: 0.9,
        max_tokens: 4000,
        stream: false,
      }),
      planKey.key,
    );
    expect(res!.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toMatchObject({
      model: "deepseek-v3",
      messages: [{ role: "user", content: "hello" }],
      reasoning_effort: "low",
      thinking: { type: "disabled" },
      temperature: 0.1,
      top_p: 0.9,
      max_tokens: 512,
      extra_body: { thinking: { type: "disabled" } },
      stream: false,
    });
  });

  it("applies only the Anthropic-compatible subset on the Anthropic surface", async () => {
    const provider = await createProvider({
      name: "Claude",
      kind: "anthropic",
      baseUrl: "https://claude.test",
      apiKey: "sk-ant",
      modelMapping: { "claude-client": "claude-3-5-sonnet" },
    });
    const plan = await createPlan({
      name: "翻译",
      kind: "local",
      localModel: "claude-translate",
      pool: [
        {
          providerId: provider.id,
          model: "claude-client",
          parameters: {
            reasoning_effort: "low",
            thinking: { type: "disabled" },
            temperature: 0.1,
            max_tokens: 512,
          },
        },
      ],
    });
    const user = await createUser({
      username: "local-ant-param-" + Math.random().toString(36).slice(2, 6),
      password: "x",
      quotaType: "credits",
      quotaLimit: 1000,
    });
    const key = await createApiKey({ userId: user.id, label: "plan", planId: plan.id });
    const calls = captureFetch((call) => anthropicResponse(String(call.body.model)));

    const res = await forwardIfPlanKey(
      post("/api/anthropic/v1/messages", {
        model: "claude-translate",
        max_tokens: 100,
        temperature: 0.9,
        messages: [{ role: "user", content: "hi" }],
      }),
      key.key,
    );
    expect(res!.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].body.model).toBe("claude-3-5-sonnet");
    expect(calls[0].body.thinking).toEqual({ type: "disabled" });
    expect(calls[0].body.temperature).toBe(0.1);
    expect(calls[0].body.max_tokens).toBe(512);
    expect(calls[0].body).not.toHaveProperty("reasoning_effort");
    expect(calls[0].body.messages).toEqual([{ role: "user", content: "hi" }]);
  });

  it("applies the plan parameters through an ordinary key as well", async () => {
    const { user, ordinaryKey } = await seedChatPlan(
      { reasoning_effort: "low", thinking: { type: "disabled" }, max_tokens: 512 },
      true,
    );
    const calls = captureFetch((call) => chatResponse(String(call.body.model)));

    const result = await proxyChatCompletion({
      req: {
        model: "web-translate",
        messages: [{ role: "user", content: "hello" }],
        reasoning_effort: "high",
        max_tokens: 4000,
      } as never,
      apiKey: ordinaryKey.key,
      user,
    });
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toMatchObject({
      model: "deepseek-v3",
      reasoning_effort: "low",
      thinking: { type: "disabled" },
      max_tokens: 512,
    });
  });

  it("never lets a stored parameter replace model, messages or stream", () => {
    const entry = {
      parameters: {
        model: "other-model",
        messages: [],
        stream: true,
        temperature: 0.1,
      },
    } as Pick<PlanPoolEntry, "parameters">;
    const body = applyLocalPlanParameters(
      { model: "web-translate", messages: [{ role: "user", content: "hi" }], stream: false },
      entry,
      "openai-chat",
    );
    expect(body).toEqual({
      model: "web-translate",
      messages: [{ role: "user", content: "hi" }],
      stream: false,
      temperature: 0.1,
    });
  });

  it("applies each pool entry's own parameters as rotation picks it", async () => {
    const first = await createProvider({
      name: "DeepSeek",
      kind: "openai",
      baseUrl: "https://ds.test/v1",
      apiKey: "sk-ds",
      modelMapping: { "shared-model": "deepseek-v3" },
    });
    const second = await createProvider({
      name: "GLM",
      kind: "openai",
      baseUrl: "https://glm.test/v1",
      apiKey: "sk-glm",
      modelMapping: { "shared-model": "glm-4" },
    });
    const plan = await createPlan({
      name: "翻译",
      kind: "local",
      localModel: "web-translate",
      pool: [
        {
          providerId: first.id,
          model: "shared-model",
          parameters: { reasoning_effort: "low", thinking: { type: "disabled" } },
        },
        {
          providerId: second.id,
          model: "shared-model",
          parameters: { reasoning_effort: "none", temperature: 0.1 },
        },
      ],
    });
    const user = await createUser({
      username: "local-rotate-param-" + Math.random().toString(36).slice(2, 6),
      password: "x",
      quotaType: "credits",
      quotaLimit: 1000,
    });
    const planKey = await createApiKey({ userId: user.id, label: "plan", planId: plan.id });
    const calls = captureFetch((call) => chatResponse(String(call.body.model)));

    for (let i = 0; i < 2; i++) {
      const res = await forwardIfPlanKey(
        post("/api/v1/chat/completions", {
          model: "web-translate",
          messages: [{ role: "user", content: "hello" }],
          reasoning_effort: "high",
        }),
        planKey.key,
      );
      expect(res!.status).toBe(200);
    }
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe("https://ds.test/v1/chat/completions");
    expect(calls[0].body).toMatchObject({
      model: "deepseek-v3",
      reasoning_effort: "low",
      thinking: { type: "disabled" },
    });
    expect(calls[0].body).not.toHaveProperty("temperature");
    expect(calls[1].url).toBe("https://glm.test/v1/chat/completions");
    expect(calls[1].body).toMatchObject({
      model: "glm-4",
      reasoning_effort: "none",
      temperature: 0.1,
    });
    expect(calls[1].body).not.toHaveProperty("thinking");
  });

  it("migrates a legacy plan-wide parameters value onto each pool entry", async () => {
    const provider = await createProvider({
      name: "DeepSeek",
      kind: "openai",
      baseUrl: "https://ds.test/v1",
      apiKey: "sk-ds",
      modelMapping: { "deepseek-chat": "deepseek-v3" },
    });
    const plan = await createPlan({
      name: "翻译",
      kind: "local",
      localModel: "web-translate",
      pool: [{ providerId: provider.id, model: "deepseek-chat" }],
    });
    // Simulate a row written by the previous build, where parameters lived on
    // the plan rather than on each pool model.
    run("UPDATE plans SET parameters = ? WHERE id = ?", [
      JSON.stringify({ reasoning_effort: "low", thinking: { type: "disabled" } }),
      plan.id,
    ]);

    const read = await getPlanById(plan.id);
    expect(read!.pool![0].parameters).toEqual({
      reasoning_effort: "low",
      thinking: { type: "disabled" },
    });

    // The next save persists the value per entry and clears the legacy column.
    await updatePlan(plan.id, { name: "改名" });
    const stored = await getPlanById(plan.id);
    expect(stored!.name).toBe("改名");
    expect(stored!.pool![0].parameters).toEqual({
      reasoning_effort: "low",
      thinking: { type: "disabled" },
    });
    const legacyColumn = (await import("@/lib/db/sqlite")).getOne<{ parameters: string }>(
      "SELECT parameters FROM plans WHERE id = ?",
      [plan.id],
    );
    expect(legacyColumn?.parameters).toBe("{}");
  });

  it("normalizes and round-trips the editor draft", () => {
    const result = normalizeLocalPlanParameters({
      reasoning_effort: " low ",
      thinking: { type: " disabled ", budget_tokens: 1024 },
      temperature: 0.2,
      top_p: 0.9,
      max_tokens: 1024,
      extra_body: { thinking: { type: "disabled" } },
    });
    expect(result).toEqual({
      ok: true,
      parameters: {
        reasoning_effort: "low",
        thinking: { type: "disabled", budget_tokens: 1024 },
        temperature: 0.2,
        top_p: 0.9,
        max_tokens: 1024,
        extra_body: { thinking: { type: "disabled" } },
      },
    });
    if (!result.ok) return;
    const draft = readLocalPlanParameterDraft(result.parameters);
    expect(draft).toMatchObject({
      reasoningEffort: "low",
      thinkingType: "disabled",
      temperature: "0.2",
      topP: "0.9",
      maxTokens: "1024",
    });
    const rebuilt = buildLocalPlanParameters({
      reasoningEffort: draft.reasoningEffort,
      thinkingType: draft.thinkingType,
      temperature: 0.2,
      topP: 0.9,
      maxTokens: 1024,
      extra: { extra_body: { thinking: { type: "disabled" } }, thinking: { budget_tokens: 1024 } },
    });
    expect(rebuilt).toEqual(result.parameters);
  });

  it("rejects protected keys and malformed known fields", () => {
    expect(normalizeLocalPlanParameters({ model: "x" }).ok).toBe(false);
    expect(normalizeLocalPlanParameters({ reasoning_effort: 1 }).ok).toBe(false);
    expect(normalizeLocalPlanParameters({ thinking: "disabled" }).ok).toBe(false);
    expect(normalizeLocalPlanParameters({ temperature: -1 }).ok).toBe(false);
    expect(normalizeLocalPlanParameters({ top_p: 1.5 }).ok).toBe(false);
    expect(normalizeLocalPlanParameters({ max_tokens: 1.5 }).ok).toBe(false);
  });
});
