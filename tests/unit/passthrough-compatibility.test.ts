/**
 * tests/unit/passthrough-compatibility.test.ts
 *
 * Passthrough is the default, compatibility-first mode; protocol translation
 * is the opt-in beta alternative. These tests pin the parts that make that
 * promise real:
 *
 *  - new providers and templates default to passthrough;
 *  - passthrough serves only the declared upstream dialects, natively;
 *  - passthrough keeps every vendor-specific body field, does not inject
 *    `stream_options`, and merges operator headers plus the safe client
 *    protocol negotiation headers;
 *  - the upgraded protocol presets and cross-protocol converters map the
 *    parameters the API docs define.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createApiKey } from "@/lib/db/keys";
import { createUser, getUserById } from "@/lib/db/users";
import { createProvider } from "@/lib/db/providers";
import { listUsageByKey } from "@/lib/db/usage";
import { proxyChatCompletion } from "@/lib/proxy/chat";
import { proxyAnthropicMessage } from "@/lib/proxy/anthropic";
import { proxyResponsesNative } from "@/lib/proxy/dialects/responses";
import { providerFaces, type Provider } from "@/lib/db/types";
import {
  DEFAULT_PROTOCOL_MODE,
  isBetaProtocolMode,
  passthroughRoutes,
  routesOf,
  serializeRoutes,
} from "@/lib/protocol/surface-routes";
import { TEXT_PROTOCOL_PRESETS } from "@/lib/protocol/text-protocols";
import { applyParameterPolicy } from "@/lib/protocol/parameter-policy";
import { responsesToGeminiRequest } from "@/lib/protocol/gemini";
import { anthropicToResponsesRequest } from "@/lib/protocol/anthropic";
import { responsesToAnthropicRequest } from "@/lib/proxy/converters/anthropic";
import {
  chatToResponsesRequest,
  responsesToChatRequest,
} from "@/lib/proxy/converters/chat";
import { templateValues, getTemplateById } from "@/lib/providers/templates";

const CHAT_JSON = JSON.stringify({
  id: "chatcmpl-1",
  object: "chat.completion",
  created: 1,
  model: "up-model",
  choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
});

const RESPONSES_JSON = JSON.stringify({
  id: "resp_1",
  object: "response",
  status: "completed",
  model: "up-model",
  output: [],
  usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
});

async function seedUserAndKey(): Promise<{
  key: Awaited<ReturnType<typeof createApiKey>>["key"];
  user: NonNullable<Awaited<ReturnType<typeof getUserById>>>;
}> {
  const u = await createUser({
    username: "pass-" + Math.random().toString(36).slice(2, 6),
    password: "x",
    quotaType: "credits",
    quotaLimit: 1000,
    allowedModels: null,
  });
  const created = await createApiKey({ userId: u.id, label: "l" });
  return { key: created.key, user: (await getUserById(u.id))! };
}

describe("passthrough is the default protocol mode", () => {
  it("new providers start in passthrough with kind-based dialects", async () => {
    __resetDbForTest();
    const p = await createProvider({
      name: "Default",
      kind: "openai",
      baseUrl: "https://up.test/v1",
      apiKey: "sk-up",
      modelMapping: { m: "up" },
    });
    expect(DEFAULT_PROTOCOL_MODE).toBe("passthrough");
    expect(p.protocolMode).toBe("passthrough");
    expect(isBetaProtocolMode(p.protocolMode)).toBe(false);
    expect(p.upstreamDialects).toEqual(["chat"]);
    const routes = routesOf(p);
    expect(routes["openai-chat"]).toEqual({ kind: "passthrough" });
    expect(routes["openai-responses"]).toEqual({ kind: "unsupported" });
    expect(routes["anthropic-messages"]).toEqual({ kind: "unsupported" });
    expect(routes["gemini-generate"]).toEqual({ kind: "unsupported" });
  });

  it("an Anthropic-kind row serves only the Anthropic surface natively", async () => {
    __resetDbForTest();
    const p = await createProvider({
      name: "Anthropic",
      kind: "anthropic",
      baseUrl: "https://up.test",
      apiKey: "sk-up",
      modelMapping: { m: "up" },
    });
    expect(p.protocolMode).toBe("passthrough");
    expect(p.upstreamDialects).toEqual(["anthropic"]);
    expect(providerFaces(p)).toEqual({
      openai: null,
      anthropic: { baseUrl: "https://up.test", mode: "native" },
    });
  });

  it("protocol translation is marked beta", () => {
    expect(isBetaProtocolMode("preset")).toBe(true);
    expect(isBetaProtocolMode("custom")).toBe(true);
    expect(isBetaProtocolMode("passthrough")).toBe(false);
  });

  it("templates select passthrough and carry their dialects", () => {
    const picked = templateValues(getTemplateById("openai")!);
    expect(picked.protocolMode).toBe("passthrough");
    expect(picked.upstreamDialects).toEqual(["chat", "responses"]);
  });

  it("passthroughRoutes filters by declared dialects, and serves nothing when empty", () => {
    const chatOnly = passthroughRoutes(["chat"]);
    expect(chatOnly["openai-chat"]).toEqual({ kind: "passthrough" });
    expect(chatOnly["openai-responses"]).toEqual({ kind: "unsupported" });
    for (const route of Object.values(passthroughRoutes([]))) {
      expect(route).toEqual({ kind: "unsupported" });
    }
  });
});

describe("passthrough forwards the request body untouched", () => {
  beforeEach(() => {
    __resetDbForTest();
  });

  it("keeps vendor-specific chat parameters and does not inject stream_options", async () => {
    const { key, user } = await seedUserAndKey();
    const provider = await createProvider({
      name: "Vendor",
      kind: "openai",
      baseUrl: "https://up.test/v1",
      apiKey: "sk-upstream",
      priority: 0,
      modelMapping: { "client-m": "up-model" },
    });
    const fetchMock = vi.fn(async (_u: string, _init?: RequestInit) => new Response(CHAT_JSON, { status: 200 }));
    await proxyChatCompletion({
      req: {
        model: "client-m",
        messages: [{ role: "user", content: "hi" }],
        stream: true,
        reasoning_effort: "max",
        thinking: { type: "adaptive" },
        reasoning_split: true,
        enable_thinking: true,
        thinking_budget: 2048,
        chat_template_kwargs: { enable_thinking: false },
        search_parameters: { mode: "auto" },
        vendor_only_flag: "keep-me",
      } as never,
      apiKey: key,
      user,
      deps: { fetchImpl: fetchMock as unknown as typeof fetch },
    });
    expect(provider.protocolMode).toBe("passthrough");
    const sent = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body ?? "{}"),
    ) as Record<string, unknown>;
    expect(sent.model).toBe("up-model");
    expect(sent.stream).toBe(true);
    expect(sent).not.toHaveProperty("stream_options");
    expect(sent.reasoning_effort).toBe("max");
    expect(sent.thinking).toEqual({ type: "adaptive" });
    expect(sent.reasoning_split).toBe(true);
    expect(sent.enable_thinking).toBe(true);
    expect(sent.thinking_budget).toBe(2048);
    expect(sent.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(sent.search_parameters).toEqual({ mode: "auto" });
    expect(sent.vendor_only_flag).toBe("keep-me");
  });

  it("preserves a client-supplied stream_options on a stream instead of overwriting it", async () => {
    const { key, user } = await seedUserAndKey();
    await createProvider({
      name: "Vendor",
      kind: "openai",
      baseUrl: "https://up.test/v1",
      apiKey: "sk-upstream",
      priority: 0,
      modelMapping: { "client-m": "up-model" },
    });
    const fetchMock = vi.fn(async (_u: string, _init?: RequestInit) => new Response(CHAT_JSON, { status: 200 }));
    await proxyChatCompletion({
      req: {
        model: "client-m",
        messages: [{ role: "user", content: "hi" }],
        stream: true,
        stream_options: { include_usage: false, custom: 1 },
      } as never,
      apiKey: key,
      user,
      deps: { fetchImpl: fetchMock as unknown as typeof fetch },
    });
    const sent = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body ?? "{}"),
    ) as Record<string, unknown>;
    expect(sent.stream_options).toEqual({ include_usage: false, custom: 1 });
  });

  it("still strips stream_options for a non-streaming request", async () => {
    const { key, user } = await seedUserAndKey();
    await createProvider({
      name: "Vendor",
      kind: "openai",
      baseUrl: "https://up.test/v1",
      apiKey: "sk-upstream",
      priority: 0,
      modelMapping: { "client-m": "up-model" },
    });
    const fetchMock = vi.fn(async (_u: string, _init?: RequestInit) => new Response(CHAT_JSON, { status: 200 }));
    await proxyChatCompletion({
      req: {
        model: "client-m",
        messages: [{ role: "user", content: "hi" }],
        stream_options: { include_usage: true },
      } as never,
      apiKey: key,
      user,
      deps: { fetchImpl: fetchMock as unknown as typeof fetch },
    });
    const sent = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body ?? "{}"),
    ) as Record<string, unknown>;
    expect(sent).not.toHaveProperty("stream_options");
    expect(sent.stream).toBe(false);
  });

  it("keeps Responses-only fields on a native Responses upstream", async () => {
    const { key, user } = await seedUserAndKey();
    const provider = await createProvider({
      name: "Responses",
      kind: "openai",
      baseUrl: "https://up.test/v1",
      apiKey: "sk-upstream",
      protocolMode: "passthrough",
      upstreamDialects: ["responses"],
      modelMapping: { "client-m": "up-model" },
    });
    const fetchMock = vi.fn(async (_u: string, _init?: RequestInit) => new Response(RESPONSES_JSON, { status: 200 }));
    await proxyResponsesNative({
      req: {
        model: "client-m",
        input: "hi",
        reasoning: { effort: "high" },
        text: { verbosity: "low" },
        store: false,
        background: true,
        vendor_only: "keep-me",
      } as never,
      apiKey: key,
      user,
      provider,
      deps: { fetchImpl: fetchMock as unknown as typeof fetch },
    });
    const sent = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body ?? "{}"),
    ) as Record<string, unknown>;
    expect(sent.model).toBe("up-model");
    expect(sent.reasoning).toEqual({ effort: "high" });
    expect(sent.text).toEqual({ verbosity: "low" });
    expect(sent.store).toBe(false);
    expect(sent.background).toBe(true);
    expect(sent.vendor_only).toBe("keep-me");
  });

  it("keeps Anthropic thinking and output_config, and strips stream_options", async () => {
    const { key, user } = await seedUserAndKey();
    await createProvider({
      name: "Anthropic",
      kind: "anthropic",
      baseUrl: "https://up.test",
      apiKey: "sk-upstream",
      modelMapping: { "client-m": "up-model" },
    });
    const fetchMock = vi.fn(async (_u: string, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          id: "msg_1",
          type: "message",
          role: "assistant",
          model: "up-model",
          content: [{ type: "text", text: "ok" }],
          stop_reason: "end_turn",
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
        { status: 200 },
      ),
    );
    await proxyAnthropicMessage({
      req: {
        model: "client-m",
        max_tokens: 32,
        messages: [{ role: "user", content: "hi" }],
        thinking: { type: "adaptive" },
        output_config: { effort: "high" },
        stream_options: { include_usage: true },
      } as never,
      apiKey: key,
      user,
      deps: { fetchImpl: fetchMock as unknown as typeof fetch },
    });
    const sent = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body ?? "{}"),
    ) as Record<string, unknown>;
    expect(sent.thinking).toEqual({ type: "adaptive" });
    expect(sent.output_config).toEqual({ effort: "high" });
    expect(sent).not.toHaveProperty("stream_options");
    expect(sent.stream).toBe(false);
  });

  it("forwards operator headers and protocol negotiation headers, but not client auth", async () => {
    const { key, user } = await seedUserAndKey();
    await createProvider({
      name: "Vendor",
      kind: "openai",
      baseUrl: "https://up.test/v1",
      apiKey: "sk-upstream",
      priority: 0,
      headers: { "X-Custom": "yes", "api-version": "2024-08-01-preview" },
      modelMapping: { "client-m": "up-model" },
    });
    const fetchMock = vi.fn(async (_u: string, _init?: RequestInit) => new Response(CHAT_JSON, { status: 200 }));
    await proxyChatCompletion({
      req: { model: "client-m", messages: [{ role: "user", content: "hi" }] },
      apiKey: key,
      user,
      deps: {
        fetchImpl: fetchMock as unknown as typeof fetch,
        clientHeaders: new Headers({
          "OpenAI-Beta": "assistants=v2",
          Authorization: "Bearer client-secret-should-not-pass",
          Cookie: "session=secret",
        }),
      },
    });
    const headers = (fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)
      ?.headers as Record<string, string>;
    expect(headers["X-Custom"]).toBe("yes");
    expect(headers["api-version"]).toBe("2024-08-01-preview");
    expect(headers["OpenAI-Beta"]).toBe("assistants=v2");
    expect(headers.Authorization).toBe("Bearer sk-upstream");
    expect(JSON.stringify(headers)).not.toContain("client-secret-should-not-pass");
    expect(JSON.stringify(headers)).not.toContain("session=secret");
  });

  it("forwards anthropic-beta and lets operator headers override the version", async () => {
    const { key, user } = await seedUserAndKey();
    await createProvider({
      name: "Anthropic",
      kind: "anthropic",
      baseUrl: "https://up.test",
      apiKey: "sk-upstream",
      headers: { "anthropic-version": "2025-01-01" },
      modelMapping: { "client-m": "up-model" },
    });
    const fetchMock = vi.fn(async (_u: string, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          id: "msg_1",
          type: "message",
          role: "assistant",
          model: "up-model",
          content: [{ type: "text", text: "ok" }],
          stop_reason: "end_turn",
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
        { status: 200 },
      ),
    );
    await proxyAnthropicMessage({
      req: { model: "client-m", max_tokens: 16, messages: [{ role: "user", content: "hi" }] },
      apiKey: key,
      user,
      deps: {
        fetchImpl: fetchMock as unknown as typeof fetch,
        clientHeaders: new Headers({ "anthropic-beta": "interleaved-thinking-2025-05-14" }),
      },
    });
    const headers = (fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)
      ?.headers as Record<string, string>;
    expect(headers["anthropic-beta"]).toBe("interleaved-thinking-2025-05-14");
    expect(headers["anthropic-version"]).toBe("2025-01-01");
  });
});

describe("the protocol mode is still available, marked beta", () => {
  it("preset translates another surface when the client protocol differs", async () => {
    __resetDbForTest();
    const p = await createProvider({
      name: "Chat",
      kind: "openai",
      baseUrl: "https://up.test/v1",
      apiKey: "sk-up",
      protocolMode: "preset",
      upstreamDialects: ["chat"],
      modelMapping: { m: "up" },
    });
    expect(isBetaProtocolMode(p.protocolMode)).toBe(true);
    expect(routesOf(p)["openai-responses"]).toEqual({ kind: "route", dialect: "chat" });
    expect(providerFaces(p).anthropic).toEqual({
      baseUrl: "https://up.test",
      mode: "translated",
    });
    // The stored table is always the effective one.
    expect(p.surfaceRoutes).toEqual(serializeRoutes(routesOf(p)));
  });

  it("custom mode is where parameter rules are writable and executed", () => {
    const spec = TEXT_PROTOCOL_PRESETS["anthropic-messages"];
    const out = applyParameterPolicy(
      {
        max_completion_tokens: 64,
        stop: ["END"],
        reasoning_effort: "high",
        thinking: { type: "adaptive" },
        stream_options: { include_usage: true },
        vendor_only: "keep",
      },
      spec,
    ).body;
    expect(out.max_tokens).toBe(64);
    expect(out.stop_sequences).toEqual(["END"]);
    expect(out.output_config).toEqual({ effort: "high" });
    expect(out.thinking).toEqual({ type: "adaptive" });
    expect(out).not.toHaveProperty("stream_options");
    expect(out.vendor_only).toBe("keep");
  });
});

describe("upgraded protocol presets and converters follow the API docs", () => {
  it("openai-chat clamps documented ranges but keeps reasoning extensions", () => {
    const out = applyParameterPolicy(
      {
        temperature: 5,
        top_p: 2,
        frequency_penalty: -9,
        top_logprobs: 99,
        thinking: { type: "disabled" },
        enable_thinking: false,
        reasoning_effort: "xhigh",
        stream_options: { include_usage: true },
      },
      TEXT_PROTOCOL_PRESETS["openai-chat"],
    ).body;
    expect(out.temperature).toBe(2);
    expect(out.top_p).toBe(1);
    expect(out.frequency_penalty).toBe(-2);
    expect(out.top_logprobs).toBe(20);
    expect(out.thinking).toEqual({ type: "disabled" });
    expect(out.enable_thinking).toBe(false);
    expect(out.reasoning_effort).toBe("xhigh");
    expect(out.stream_options).toEqual({ include_usage: true });
  });

  it("gemini moves effort and thinking fields into thinkingConfig", () => {
    const spec = TEXT_PROTOCOL_PRESETS["gemini-generate"];
    const out = applyParameterPolicy(
      {
        temperature: 0.4,
        top_p: 0.9,
        top_k: 40,
        max_tokens: 512,
        stop: ["END"],
        thinking_budget: 1024,
        thinking_level: "low",
        include_thoughts: true,
        reasoning_effort: "high",
      },
      spec,
    ).body;
    expect(out.generationConfig).toEqual({
      temperature: 0.4,
      topP: 0.9,
      topK: 40,
      maxOutputTokens: 512,
      stopSequences: ["END"],
      thinkingConfig: {
        thinkingBudget: 1024,
        thinkingLevel: "high",
        includeThoughts: true,
      },
    });
  });

  it("responses-to-chat keeps store and prompt_cache_key", () => {
    const out = responsesToChatRequest({
      model: "m",
      input: "hi",
      store: false,
      prompt_cache_key: "cache-1",
      reasoning: { effort: "high" },
    } as never) as Record<string, unknown>;
    expect(out.store).toBe(false);
    expect(out.prompt_cache_key).toBe("cache-1");
    expect(out.reasoning_effort).toBe("high");
  });

  it("chat-to-responses maps reasoning, text, tools and metadata", () => {
    const out = chatToResponsesRequest({
      model: "m",
      messages: [{ role: "user", content: "hi" }],
      reasoning_effort: "high",
      response_format: { type: "json_object" },
      verbosity: "low",
      tools: [
        {
          type: "function",
          function: { name: "f", description: "d", parameters: { type: "object" } },
        },
      ],
      tool_choice: { type: "function", function: { name: "f" } },
      store: false,
      metadata: { a: "b" },
      prompt_cache_key: "ck",
    } as never) as Record<string, unknown>;
    expect(out.reasoning).toEqual({ effort: "high" });
    expect(out.text).toEqual({ verbosity: "low", format: { type: "json_object" } });
    expect(out.tools).toEqual([
      { type: "function", name: "f", description: "d", parameters: { type: "object" } },
    ]);
    expect(out.tool_choice).toEqual({ type: "function", name: "f" });
    expect(out.store).toBe(false);
    expect(out.metadata).toEqual({ a: "b" });
    expect(out.prompt_cache_key).toBe("ck");
  });

  it("responses-to-anthropic maps effort, stop, tools and metadata", () => {
    const out = responsesToAnthropicRequest({
      model: "m",
      input: "hi",
      reasoning: { effort: "high" },
      stop: ["END"],
      tools: [{ type: "function", name: "f", parameters: { type: "object" } }],
      tool_choice: { type: "function", name: "f" },
      metadata: { user_id: "u1" },
    } as never);
    expect(out.output_config).toEqual({ effort: "high" });
    expect(out.stop_sequences).toEqual(["END"]);
    expect(out.tools).toEqual([
      { name: "f", input_schema: { type: "object" } },
    ]);
    expect(out.tool_choice).toEqual({ type: "tool", name: "f" });
    expect(out.metadata).toEqual({ user_id: "u1" });
  });

  it("anthropic-to-responses maps output_config effort and disabled thinking", () => {
    const high = anthropicToResponsesRequest({
      model: "m",
      max_tokens: 32,
      messages: [{ role: "user", content: "hi" }],
      output_config: { effort: "high" },
      metadata: { user_id: "u1" },
    }) as Record<string, unknown>;
    expect(high.reasoning).toEqual({ effort: "high" });
    expect(high.metadata).toEqual({ user_id: "u1" });

    const off = anthropicToResponsesRequest({
      model: "m",
      max_tokens: 32,
      messages: [{ role: "user", content: "hi" }],
      thinking: { type: "disabled" },
    }) as Record<string, unknown>;
    expect(off.reasoning).toEqual({ effort: "none" });
  });

  it("responses-to-gemini maps effort, budget, level and sampling fields", () => {
    const out = responsesToGeminiRequest({
      model: "m",
      input: "hi",
      reasoning: { effort: "high" },
      thinking_budget: 2048,
      include_thoughts: true,
      top_k: 32,
      presence_penalty: 0.1,
      frequency_penalty: 0.2,
      seed: 7,
    } as never);
    expect(out.generationConfig?.thinkingConfig).toEqual({
      thinkingLevel: "high",
      thinkingBudget: 2048,
      includeThoughts: true,
    });
    expect(out.generationConfig?.topK).toBe(32);
    expect(out.generationConfig?.presencePenalty).toBe(0.1);
    expect(out.generationConfig?.frequencyPenalty).toBe(0.2);
    expect(out.generationConfig?.seed).toBe(7);

    const off = responsesToGeminiRequest({
      model: "m",
      input: "hi",
      reasoning: { effort: "none" },
    });
    expect(off.generationConfig?.thinkingConfig).toEqual({ thinkingBudget: 0 });
  });
});
