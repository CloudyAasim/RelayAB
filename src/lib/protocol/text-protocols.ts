/**
 * src/lib/protocol/text-protocols.ts
 *
 * The four shapes a text provider can speak, as ready-made specs.
 *
 * A preset is an ordinary spec with `parameters` filled in. An operator who
 * picks `openai-chat` and changes nothing gets a transparent relay; one whose
 * vendor deviates edits the mapping, and the spec-check contract still applies.
 *
 * The parameter lists below are assembled from the official API references and
 * major vendor documentation (OpenAI, Anthropic, Google, DeepSeek, MiniMax,
 * Qwen/DashScope, Moonshot/Kimi, Zhipu, xAI, Groq, OpenRouter, Mistral, Ollama,
 * vLLM, Together, Fireworks). The matrix, sources and vendor quirks live in
 * `docs/文本适配协议/parameters.md`.
 *
 * **Undeclared parameters always pass through.** The declarations exist so the
 * operator (and the assistant) can see the vocabulary and so obvious range
 * violations are trapped; absence is never a drop.
 */
import type { TextProtocol, TextSpec } from "./text-spec";

const OPENAI_CHAT: TextSpec = {
  specVersion: 1,
  protocol: "openai-chat",
  parameters: {
    // Reasoning and thinking: OpenAI's flat reasoning_effort/verbosity plus
    // the extensions vendors accept on the same OpenAI-compatible endpoint.
    reasoning_effort: { mode: "passthrough" },
    reasoning: { mode: "passthrough" },
    verbosity: { mode: "passthrough" },
    thinking: { mode: "passthrough" }, // DeepSeek, MiniMax, Kimi, GLM, …
    reasoning_split: { mode: "passthrough" }, // MiniMax
    enable_thinking: { mode: "passthrough" }, // Qwen / vLLM / SGLang
    thinking_budget: { mode: "passthrough" }, // Qwen / DashScope
    think: { mode: "passthrough" }, // Ollama-compatible shims
    chat_template_kwargs: { mode: "passthrough" }, // vLLM / SGLang
    reasoning_format: { mode: "passthrough" }, // Groq
    include_reasoning: { mode: "passthrough" }, // Groq / vLLM
    prompt_mode: { mode: "passthrough" }, // Mistral Magistral

    // Sampling. Bounds follow the OpenAI Chat Completions reference; max_tokens
    // is model-dependent, so it stays untouched rather than clipped.
    temperature: { mode: "clamp", min: 0, max: 2 },
    top_p: { mode: "clamp", min: 0, max: 1 },
    frequency_penalty: { mode: "clamp", min: -2, max: 2 },
    presence_penalty: { mode: "clamp", min: -2, max: 2 },
    max_tokens: { mode: "passthrough" },
    max_completion_tokens: { mode: "passthrough" },
    stop: { mode: "passthrough" },
    seed: { mode: "passthrough" },
    n: { mode: "passthrough" },
    logit_bias: { mode: "passthrough" },
    logprobs: { mode: "passthrough" },
    top_logprobs: { mode: "clamp", min: 0, max: 20 },

    // Tools, structured output and multimodal fields.
    tools: { mode: "passthrough" },
    tool_choice: { mode: "passthrough" },
    parallel_tool_calls: { mode: "passthrough" },
    functions: { mode: "passthrough" },
    function_call: { mode: "passthrough" },
    response_format: { mode: "passthrough" },
    modalities: { mode: "passthrough" },
    audio: { mode: "passthrough" },
    prediction: { mode: "passthrough" },
    web_search_options: { mode: "passthrough" },
    search_parameters: { mode: "passthrough" }, // xAI

    // Caching, routing and metadata.
    service_tier: { mode: "passthrough" },
    store: { mode: "passthrough" },
    metadata: { mode: "passthrough" },
    prompt_cache_key: { mode: "passthrough" },
    prompt_cache_retention: { mode: "passthrough" },
    safety_identifier: { mode: "passthrough" },
    user: { mode: "passthrough" },
  },
  limits: { timeoutMs: 600000 },
};

const OPENAI_RESPONSES: TextSpec = {
  specVersion: 1,
  protocol: "openai-responses",
  parameters: {
    // OpenAI nests effort in `reasoning`; flat `reasoning_effort` is kept for
    // clients that reuse the Chat spelling on this surface.
    reasoning: { mode: "passthrough" },
    reasoning_effort: { mode: "passthrough" },
    text: { mode: "passthrough" }, // { format, verbosity }
    verbosity: { mode: "passthrough" },
    max_output_tokens: { mode: "passthrough" },
    max_tokens: { mode: "passthrough" },
    temperature: { mode: "clamp", min: 0, max: 2 },
    top_p: { mode: "clamp", min: 0, max: 1 },
    top_logprobs: { mode: "clamp", min: 0, max: 20 },
    truncation: { mode: "passthrough" },

    tools: { mode: "passthrough" },
    tool_choice: { mode: "passthrough" },
    parallel_tool_calls: { mode: "passthrough" },
    previous_response_id: { mode: "passthrough" },
    conversation: { mode: "passthrough" },
    background: { mode: "passthrough" },
    include: { mode: "passthrough" },
    instructions: { mode: "passthrough" },
    input: { mode: "passthrough" },
    metadata: { mode: "passthrough" },
    store: { mode: "passthrough" },
    prompt: { mode: "passthrough" },
    prompt_cache_key: { mode: "passthrough" },
    safety_identifier: { mode: "passthrough" },
    service_tier: { mode: "passthrough" },
    max_tool_calls: { mode: "passthrough" },
    moderation: { mode: "passthrough" },
    context_management: { mode: "passthrough" },
    extra_body: { mode: "passthrough" },
  },
  limits: { timeoutMs: 600000 },
};

const ANTHROPIC_MESSAGES: TextSpec = {
  specVersion: 1,
  protocol: "anthropic-messages",
  parameters: {
    // Anthropic requires max_tokens; Chat clients send max_completion_tokens,
    // so that spelling is forwarded as max_tokens rather than dropped.
    max_tokens: { mode: "passthrough" },
    max_completion_tokens: { mode: "rename", to: "max_tokens" },
    temperature: { mode: "clamp", min: 0, max: 1 },
    top_p: { mode: "clamp", min: 0, max: 1 },
    top_k: { mode: "passthrough" },
    stop: { mode: "rename", to: "stop_sequences" },
    stop_sequences: { mode: "passthrough" },

    // Claude's current effort control is output_config.effort; cross-protocol
    // clients speak reasoning_effort, so it is moved there. `thinking` itself
    // is passed through unchanged (adaptive / enabled / disabled by model).
    thinking: { mode: "passthrough" },
    output_config: { mode: "passthrough" },
    reasoning_effort: { mode: "rename", to: "output_config.effort" },

    service_tier: { mode: "passthrough" },
    speed: { mode: "passthrough" },
    inference_geo: { mode: "passthrough" },
    metadata: { mode: "passthrough" },
    tools: { mode: "passthrough" },
    tool_choice: { mode: "passthrough" },
    mcp_servers: { mode: "passthrough" },
    container: { mode: "passthrough" },
    context_management: { mode: "passthrough" },
    cache_control: { mode: "passthrough" },
    // OpenAI-only streaming field some SDKs attach; Anthropic rejects it.
    stream_options: { mode: "drop" },
  },
  errors: [{ httpStatus: 529, code: "overloaded" }],
  limits: { timeoutMs: 600000 },
};

const GEMINI_GENERATE: TextSpec = {
  specVersion: 1,
  protocol: "gemini-generate",
  parameters: {
    // Google's native shape nests generation knobs under generationConfig; the
    // flat aliases below let a Chat-shaped body reach it without hand-writing
    // a mapping. A client that already sends `generationConfig` is untouched.
    max_tokens: { mode: "rename", to: "generationConfig.maxOutputTokens" },
    max_output_tokens: { mode: "rename", to: "generationConfig.maxOutputTokens" },
    temperature: { mode: "rename", to: "generationConfig.temperature" },
    top_p: { mode: "rename", to: "generationConfig.topP" },
    top_k: { mode: "rename", to: "generationConfig.topK" },
    stop: { mode: "rename", to: "generationConfig.stopSequences" },
    stop_sequences: { mode: "rename", to: "generationConfig.stopSequences" },
    presence_penalty: { mode: "rename", to: "generationConfig.presencePenalty" },
    frequency_penalty: { mode: "rename", to: "generationConfig.frequencyPenalty" },
    seed: { mode: "rename", to: "generationConfig.seed" },
    candidate_count: { mode: "rename", to: "generationConfig.candidateCount" },
    response_mime_type: { mode: "rename", to: "generationConfig.responseMimeType" },
    response_schema: { mode: "rename", to: "generationConfig.responseSchema" },
    response_modalities: { mode: "rename", to: "generationConfig.responseModalities" },
    // Gemini 2.5 uses a token budget; Gemini 3+ uses a discrete thinking level.
    // `reasoning_effort` is mapped to the level (beta; model-dependent).
    thinking_budget: { mode: "rename", to: "generationConfig.thinkingConfig.thinkingBudget" },
    thinking_level: { mode: "rename", to: "generationConfig.thinkingConfig.thinkingLevel" },
    include_thoughts: { mode: "rename", to: "generationConfig.thinkingConfig.includeThoughts" },
    reasoning_effort: { mode: "rename", to: "generationConfig.thinkingConfig.thinkingLevel" },
  },
  limits: { timeoutMs: 600000 },
};

/**
 * The presets the editor offers.
 *
 * **Only the surfaces the gateway serves.** `gemini-generate` was kept out of
 * this list for as long as there was no `/v1beta/models/*:generateContent` to
 * select it — an option nothing can select is a lie, and a lie in a
 * configuration UI costs more than the option is worth. That endpoint exists
 * now, so the preset belongs here.
 */
export const CONFIGURABLE_PROTOCOLS = [
  "openai-chat",
  "openai-responses",
  "anthropic-messages",
  "gemini-generate",
] as const;
export type ConfigurableProtocol = (typeof CONFIGURABLE_PROTOCOLS)[number];

export const TEXT_PROTOCOL_PRESETS: Record<TextProtocol, TextSpec> = {
  "openai-chat": OPENAI_CHAT,
  "openai-responses": OPENAI_RESPONSES,
  "anthropic-messages": ANTHROPIC_MESSAGES,
  "gemini-generate": GEMINI_GENERATE,
};

/** One-line summary for the preset picker. */
export const TEXT_PROTOCOL_LABELS: Record<TextProtocol, { zh: string; en: string; hint: string }> = {
  "openai-chat": {
    zh: "OpenAI Chat Completions",
    en: "OpenAI Chat Completions",
    hint: "大多数厂商（含 MiniMax、DeepSeek、Qwen、Kimi、GLM、OpenRouter）都是这个。已声明 reasoning_effort、thinking、reasoning_split、enable_thinking、thinking_budget、chat_template_kwargs 等思考参数，以及采样、工具、结构化输出、缓存与路由参数。",
  },
  "openai-responses": {
    zh: "OpenAI Responses",
    en: "OpenAI Responses",
    hint: "上游原生支持 /v1/responses。思考控制在嵌套的 reasoning 对象里，已声明 text、max_output_tokens、tools、previous_response_id、conversation、background 等参数。",
  },
  "anthropic-messages": {
    zh: "Anthropic Messages",
    en: "Anthropic Messages",
    hint: "Anthropic 官方或任何 /v1/messages 兼容上游。max_completion_tokens → max_tokens、stop → stop_sequences、reasoning_effort → output_config.effort；thinking 与 output_config 原样透传。",
  },
  "gemini-generate": {
    zh: "Google Gemini",
    en: "Google Gemini",
    hint: "Gemini 的 generateContent，采样参数搬进 generationConfig.*，thinking_budget / thinking_level / reasoning_effort 搬进 generationConfig.thinkingConfig.*。",
  },
};

/** A fresh, editable copy — the presets are never mutated in place. */
export function protocolPreset(protocol: TextProtocol): TextSpec {
  return structuredClone(TEXT_PROTOCOL_PRESETS[protocol]);
}
