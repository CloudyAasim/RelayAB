# 文本接口参数兼容参考（2026-12 调研）

本文是 [`文本适配协议`](./README.md) 的参数扩展依据：汇总 OpenAI、Anthropic、
Google 官方接口以及主流兼容厂商的公开参数文档，说明 RelayAB 的文本协议预设和
跨协议转换分别怎么处理这些参数。

> 厂商 API 迭代很快，本文记录的是调研时官方文档的公开说明。遇到差异时以厂商当前
> 官方文档为准；需要覆盖新参数时，优先用 `custom` 模式写一条 `parameters` 规则，
> 不需要改代码。

## 0. 模式定位：透传优先，协议模式是测试版

| 模式 | 定位 | 参数行为 |
|---|---|---|
| `passthrough`（默认、推荐） | 主用模式 | 只服务 `upstreamDialects` 声明的协议；请求体除模型映射与流控外**原样转发**，厂商特有参数全部保留 |
| `preset`（协议模式 · 预设，测试版） | 可选 | 声明上游方言，其余客户端接口自动转换到第一个声明的方言；参数按预设 spec 处理 |
| `custom`（协议模式 · 自定义，测试版） | 可选 | 手写 `surfaceRoutes` 路由表与 `textSpecs` 参数规则 |

**为什么默认透传**：跨协议转换（Chat ↔ Responses ↔ Anthropic ↔ Gemini）必须重建
请求体，厂商扩展字段（思考开关、预算、搜索参数、缓存键等）在转换层没有对应位置时
会被丢弃，或者触发上游的严格校验。透传把客户端的原始协议直接送到会说该协议的上游，
兼容性最好。只有客户端协议与上游不一致、确实需要转换时，才启用测试版的协议模式。

---

## 1. OpenAI Chat Completions

官方参考：<https://platform.openai.com/docs/api-reference/chat/create>
（以及 `developers.openai.com/api/reference` 的 Create chat completion）。

| 类别 | 参数 | 说明 / 参数范围 | RelayAB 预设处理 |
|---|---|---|---|
| 思考 | `reasoning_effort` | 推理强度；不同模型支持的值不同（如 `minimal/low/medium/high`），新模型可能新增档位 | `passthrough` |
| 思考 | `verbosity` | 输出详细程度 | `passthrough` |
| 采样 | `temperature` | `0`–`2` | `clamp(0, 2)` |
| 采样 | `top_p` | `0`–`1` | `clamp(0, 1)` |
| 采样 | `frequency_penalty` / `presence_penalty` | `-2`–`2` | `clamp(-2, 2)` |
| 采样 | `max_tokens` / `max_completion_tokens` | 最大输出 token；`max_tokens` 已标记 deprecated，推理模型推荐 `max_completion_tokens`，上限因模型而异 | `passthrough`（不设固定上限） |
| 采样 | `stop`、`seed`、`n`、`logit_bias`、`logprobs`、`top_logprobs` | `top_logprobs` 0–20 | `top_logprobs` clamp(0,20)，其余 passthrough |
| 工具 | `tools`、`tool_choice`、`parallel_tool_calls`、`functions`、`function_call` | 工具调用与并行调用 | `passthrough` |
| 输出 | `response_format` | `text` / `json_object` / `json_schema` | `passthrough` |
| 多模态 | `modalities`、`audio`、`prediction` | 音频输出、预测输出 | `passthrough` |
| 搜索 | `web_search_options` | OpenAI 托管搜索 | `passthrough` |
| 路由/缓存 | `service_tier`、`store`、`metadata`、`prompt_cache_key`、`prompt_cache_retention`、`safety_identifier`、`user` | 服务等级、存储、缓存路由、终端用户标识 | `passthrough` |
| 流式 | `stream`、`stream_options` | `stream_options.include_usage` 用于在流末尾返回用量 | 透传模式保留客户端传值（不主动注入）；协议模式会注入 `include_usage` 以便精确计费 |

兼容厂商在该端点上常见的扩展参数：

| 扩展参数 | 使用方 | 说明 |
|---|---|---|
| `thinking` | DeepSeek、MiniMax、Kimi、GLM、Fireworks、Together | 思考开关对象，常见 `{"type":"enabled"\|"disabled"\|"adaptive"}` |
| `reasoning_effort` | DeepSeek、MiniMax、Qwen、Kimi K3、GLM、Groq、xAI、Mistral、Fireworks、Together | 思考强度；各厂商可选值不同 |
| `reasoning_split` | MiniMax | `true` 把思考内容放到 `reasoning_content`；`false` 留在 `content` 的 `<think>` 标签里 |
| `enable_thinking` / `thinking_budget` | Qwen / DashScope、vLLM / SGLang | 思考开关与思考 token 预算 |
| `chat_template_kwargs` | vLLM / SGLang | 透传给对话模板的额外参数（如 `enable_thinking`） |
| `reasoning_format` / `include_reasoning` | Groq、vLLM | 思考内容的返回格式与是否返回；二者互斥 |
| `prompt_mode` | Mistral | `reasoning` 启用 Magistral 的推理系统提示 |
| `search_parameters` | xAI | 实时搜索（来源、日期范围、引用） |
| `extra_body` | OpenAI SDK 通用 | SDK 会把 `extra_body` 的键合并到顶层请求；直连 HTTP 时也可以直接传顶层字段 |

这些扩展在 `openai-chat` 预设里都声明为 `passthrough`；**透传模式下请求体原样发送**，
不会因为未识别而被删除。

---

## 2. OpenAI Responses

官方参考：<https://platform.openai.com/docs/api-reference/responses/create>。

| 类别 | 参数 | 说明 | RelayAB 预设处理 |
|---|---|---|---|
| 思考 | `reasoning` | 对象，含 `effort`（`none/minimal/low/medium/high/xhigh/max`）与摘要等设置 | `passthrough` |
| 输出 | `text` | `{ format, verbosity }`；结构化输出用 `text.format` | `passthrough` |
| 输出 | `max_output_tokens` | 输出上限（含推理 token） | `passthrough` |
| 采样 | `temperature` / `top_p` / `top_logprobs` | 范围 0–2 / 0–1 / 0–20 | clamp 对应范围 |
| 输入 | `input`、`instructions` | 文本/多模态输入与系统指令 | `passthrough` |
| 工具 | `tools`、`tool_choice`、`parallel_tool_calls`、`max_tool_calls` | 函数工具与内置工具（web search、file search 等） | `passthrough` |
| 状态/会话 | `previous_response_id`、`conversation`、`store`、`background` | 多轮状态与后台响应 | `passthrough` |
| 其他 | `truncation`、`include`、`metadata`、`prompt`、`prompt_cache_key`、`safety_identifier`、`service_tier`、`moderation`、`context_management` | 截断、附加输出、缓存与路由 | `passthrough` |

跨协议补充（协议模式 · 测试版）：

- Responses → Chat 转换时，`reasoning.effort` 映射为 `chat.reasoning_effort`；
  `store` 与 `prompt_cache_key` 在 Chat 端点同样受支持，所以保留而不是丢弃。
- Chat → Responses 转换时，`reasoning_effort` 映射为 `reasoning.effort`；
  `response_format` 与 `verbosity` 合并进 `text`；`tools` 从 Chat 的嵌套 `function`
  形状拍平为 Responses 形状。
- Responses → Anthropic 转换时，`reasoning.effort` 映射为 `output_config.effort`，
  `tools` / `tool_choice` / `stop` / `metadata` / `service_tier` 等一并转换。
- Responses → Gemini 转换时，`reasoning.effort` 映射到
  `generationConfig.thinkingConfig.thinkingLevel`（`none` 映射为 `thinkingBudget: 0`），
  并支持 `thinking_budget` / `thinking_level` / `include_thoughts`、`top_k`、
  `presence_penalty`、`frequency_penalty`、`seed`、`candidate_count` 等。

---

## 3. Anthropic Messages

官方参考：<https://platform.claude.com/docs/api/messages/create>（Claude Platform Docs）。

| 类别 | 参数 | 说明 | RelayAB 预设处理 |
|---|---|---|---|
| 必填 | `max_tokens` | 必须为正整数；`max_completion_tokens` 会改名为它 | `max_completion_tokens` → `max_tokens` |
| 采样 | `temperature` / `top_p` | `0`–`1` | `clamp(0, 1)` |
| 采样 | `top_k` | 整数 | `passthrough` |
| 停止 | `stop_sequences` | 对应 Chat 的 `stop` | `stop` → `stop_sequences` |
| 思考 | `thinking` | `{"type":"enabled", "budget_tokens": N}` 或 `{"type":"adaptive"}` / `{"type":"disabled"}`（按模型支持） | `passthrough` |
| 思考 | `output_config` | `{"effort": "low"\|"medium"\|"high"\|"xhigh"\|"max"}`，以及输出格式等 | `passthrough`；`reasoning_effort` → `output_config.effort` |
| 能力 | `service_tier`、`speed`、`inference_geo` | 容量等级、快速输出、推理地理 | `passthrough` |
| 工具 | `tools`、`tool_choice`、`mcp_servers`、`container`、`context_management` | 工具、MCP、代码执行容器、上下文管理 | `passthrough` |
| 缓存/元数据 | `metadata`、`cache_control` | 请求元数据、提示缓存控制 | `passthrough` |
| OpenAI 遗留字段 | `stream_options` | Anthropic 不接受 | `drop`（代理也会防御性移除） |

说明：

- Anthropic 的旧文档中 `budget_tokens` 是主要思考控制；新模型（如 Claude 5.x）
  推荐 `thinking: {"type":"adaptive"}` + `output_config.effort`。协议预设不擅自改写
  `thinking` 的形状，原样透传最安全。
- `anthropic-beta` 请求头是很多能力（上下文管理、MCP、新 thinking 形态）的开关；
  RelayAB 会把客户端带来的 `anthropic-beta` / `anthropic-version` 转发到上游，
  同时允许管理员在服务商 `headers` 中覆盖默认值。

---

## 4. Google Gemini generateContent

官方参考：<https://ai.google.dev/gemini-api/docs/generate-content> 与
`https://ai.google.dev/gemini-api/docs/thinking`。

| 类别 | 参数（`generationConfig.*`） | 说明 | RelayAB 预设处理 |
|---|---|---|---|
| 采样 | `temperature`、`topP`、`topK`、`candidateCount` | `temperature` / `topP` / `topK` 范围随模型 | 顶层同名字段改名为 `generationConfig.*` |
| 采样 | `presencePenalty`、`frequencyPenalty`、`seed` | 惩罚项与确定性种子 | 顶层同名字段改名 |
| 输出 | `maxOutputTokens`、`stopSequences` | 输出上限与停止序列 | `max_tokens` / `max_output_tokens` / `stop` / `stop_sequences` 改名 |
| 输出 | `responseMimeType`、`responseSchema`、`responseModalities` | JSON 结构化输出与返回模态 | 顶层 snake_case 字段改名 |
| 思考 | `thinkingConfig.thinkingBudget` | Gemini 2.5 使用；`0` 关闭思考，`-1` 动态预算 | `thinking_budget` 改名 |
| 思考 | `thinkingConfig.thinkingLevel` | Gemini 3+ 使用（`minimal/low/medium/high` 等） | `thinking_level` 改名；`reasoning_effort` 也映射到这里（测试版，按模型支持） |
| 思考 | `thinkingConfig.includeThoughts` | 是否在响应中返回思考内容 | `include_thoughts` 改名 |

顶层字段（`contents`、`systemInstruction`、`tools`、`toolConfig`、`safetySettings`）
由 Gemini 客户端直接发送，预设不改写它们。`responsesToGeminiRequest` 也会把
`reasoning.effort` / `thinking_budget` / `thinking_level` / `include_thoughts`
转换进 `thinkingConfig`。

---

## 5. 主流兼容厂商参数差异速查

| 厂商 | 思考开关 | 思考深度 / 预算 | 思考内容位置 | 其他要点 |
|---|---|---|---|---|
| OpenAI | 推理模型由 `reasoning_effort` / `reasoning.effort` 控制（`none` 可关） | `reasoning_effort`、`reasoning.effort` | 响应中的 reasoning 部分 / `reasoning_summary` | `max_completion_tokens` 取代 `max_tokens`；`verbosity`、`prompt_cache_key`、`safety_identifier` |
| DeepSeek | `thinking: {"type":"enabled"\|"disabled"}`（默认开启） | 顶层 `reasoning_effort`（`none/low/high/max`）；Anthropic 面 `output_config.effort`；Responses 面 `reasoning.effort` | `reasoning_content`；对话前缀续写用 `reasoning_content` 回传 | `minimal/low→low`，`medium/high/xhigh→high`，`max/ultra→max` |
| MiniMax | `thinking: {"type":"disabled"\|"adaptive"}`；部分模型（M4、M3.1-Flash）始终思考，传 `disabled` 会 400 | `reasoning_effort`（`low/medium/high/xhigh/max`）；Anthropic 面 `output_config.effort`；M3 忽略 effort | `reasoning_split` 控制是否放入 `reasoning_content` | 多轮工具调用需要回传完整 assistant 消息及其 reasoning |
| 阿里 Qwen / DashScope | `enable_thinking`（部分模型用 `/think`、`/no_think` 提示词） | `thinking_budget`、`reasoning_effort`（部分模型二者不可同时使用） | `reasoning_content` / Responses 的 `reasoning_text` 事件 | 思考开启时 `max_tokens` 受限（常见 `[1, 32768]`） |
| 月之暗面 Kimi / Moonshot | `thinking: {"type":"disabled"}`（K2.6 可关；K3 系列不支持 `thinking`，始终思考） | K3 系列顶层 `reasoning_effort`（`low/high/max`，默认 `max`） | `reasoning_content` | K3 仍建议回传 assistant 的 `reasoning_content`；K2.6 关闭思考时温度固定 0.6 |
| 智谱 GLM / Z.AI | `thinking: {"type":"enabled"}` | `reasoning_effort`（`low/high/max`，GLM-5.2+） | `reasoning_content` | `do_sample`、`temperature`、`top_p` |
| xAI Grok | `reasoning_effort: "none"` 可关闭（grok-4.3 等） | `reasoning_effort`（`low/medium/high` 等，按模型） | `reasoning_content` | `search_parameters`、`web_search_options`、`from_date/to_date/max_search_results` |
| Groq | `reasoning_effort: "none"` / `include_reasoning: false` | `reasoning_effort`（`low/medium/high` 等） | `reasoning_format`: `raw` / `parsed` / `hidden`；或 `include_reasoning` | `reasoning_format` 与 `include_reasoning` 互斥；JSON/工具模式不支持 `raw` |
| OpenRouter | `reasoning: {"enabled": false}` 或 `effort: "none"` | `reasoning: {"effort": ...}` / `{"max_tokens": N}` / 顶层 `reasoning_effort` | `reasoning.exclude` 控制是否返回 | `effort` 与 `max_tokens` 不能同时传；不同模型支持的档位不同 |
| Mistral | `reasoning_effort: "none"` | `reasoning_effort`（`none/minimal/low/medium/high/xhigh`） | 响应中的 reasoning | `prompt_mode: "reasoning"`、`safe_prompt`、`random_seed`、`parallel_tool_calls` |
| Ollama | `think: false/true`（原生 `/api/chat`）；OpenAI 兼容层也支持类似参数 | 原生 `options` 对象；OpenAI 兼容层 `reasoning_effort` | `thinking` 字段 / `content` | `keep_alive`、`format`（JSON / JSON Schema）；RelayAB 只代理 OpenAI/Anthropic/Gemini 客户端接口 |
| vLLM / SGLang | `chat_template_kwargs: {"enable_thinking": false}`（Qwen3 等）；`reasoning_effort` | `reasoning_effort`（vLLM 顶层优先于 `chat_template_kwargs`） | `reasoning_content`（需要 `--reasoning-parser`） | `--reasoning-parser` 决定思考是否被拆分出来 |
| Together | `reasoning: {"enabled": false}`（部分模型） | `reasoning_effort`（`low/medium/high`，按模型） | `reasoning` 或 `reasoning_content`（按模型） | `reasoning.enabled` / `reasoning_effort` |
| Fireworks | `reasoning_effort` 接受字符串、布尔或整数（兼容扩展） | `reasoning_effort`（`none/low/medium/high/xhigh/max`）；整数表示思考 token 上限 | `reasoning_content` | `thinking` 也受支持；布尔 `true/false` 会归一化为 `medium/none` |
| Azure OpenAI | 与 OpenAI 相同（通过 API 版本和部署名路由） | `reasoning_effort` | 与 OpenAI 相同 | `api-version` 走查询参数或服务商 `headers`；`api-key` 走服务商 `headers` |

---

## 6. 预设与转换的对应关系

| 协议预设 | 改写了什么 | 原样透传了什么 |
|---|---|---|
| `openai-chat` | 仅对 OpenAI 官方给出范围的采样参数做 `clamp`（`temperature` / `top_p` / `frequency_penalty` / `presence_penalty` / `top_logprobs`） | 所有未列参数和全部厂商扩展（`thinking`、`enable_thinking`、`thinking_budget`、`search_parameters` 等） |
| `openai-responses` | 同上（`temperature` / `top_p` / `top_logprobs`） | `reasoning`、`text`、`tools`、会话与元数据字段及扩展 |
| `anthropic-messages` | `max_completion_tokens` → `max_tokens`；`stop` → `stop_sequences`；`reasoning_effort` → `output_config.effort`；`temperature` / `top_p` 限制在 0–1；丢弃 `stream_options` | `thinking`、`output_config`、`tools`、`service_tier`、`speed`、`metadata` 等 |
| `gemini-generate` | 顶层蛇形采样/思考字段搬进 `generationConfig.*`（思考进 `generationConfig.thinkingConfig.*`） | 客户端已经写好的 `contents`、`systemInstruction`、`tools`、`toolConfig`、`safetySettings` |

跨协议转换（`src/lib/proxy/converters/*`、`src/lib/protocol/*`）在本轮升级中补齐：

- `responsesToChatRequest`：保留 `store`、`prompt_cache_key` 等 Chat 也支持的字段，
  仅剔除真正 Responses-only 的字段（`input`、`instructions`、`include`、
  `previous_response_id`、`conversation`、`background`、`truncation`、`text`、
  `prompt`、`max_tool_calls`）。
- `chatToResponsesRequest`：补齐 `reasoning_effort` → `reasoning.effort`、
  `response_format`/`verbosity` → `text`、`tools` 形状转换，以及 `store`、
  `parallel_tool_calls`、`metadata`、`service_tier`、`prompt_cache_key`、
  `safety_identifier`、`user`、`seed` 等字段。
- `responsesToAnthropicRequest` / `anthropicToResponsesRequest`：补齐
  `output_config.effort` / `reasoning.effort`、`stop_sequences` / `stop`、
  `tools` / `tool_choice`、`metadata`、`service_tier`、`top_k`、`extra_body` 等。
- `responsesToGeminiRequest`：补齐 `thinkingConfig`、`top_k`、
  `presence_penalty`、`frequency_penalty`、`seed`、`candidate_count` 等。

**透传模式不经过上面的参数策略或转换层**：请求体除 `model` 映射和流控字段外原样发出，
`provider.headers` 以及安全的客户端协议头（`anthropic-beta`、`anthropic-version`、
`OpenAI-Beta` 等）会合并到上游请求。

---

## 7. 参考来源

- OpenAI Chat Completions：<https://platform.openai.com/docs/api-reference/chat/create>
- OpenAI Responses：<https://platform.openai.com/docs/api-reference/responses/create>
- OpenAI Reasoning guide：<https://platform.openai.com/docs/guides/reasoning>
- Anthropic Messages：<https://platform.claude.com/docs/api/messages/create>
- Anthropic extended thinking：<https://platform.claude.com/docs/en/build-with-claude/extended-thinking>
- Google Gemini generateContent：<https://ai.google.dev/gemini-api/docs/generate-content>
- Google Gemini thinking：<https://ai.google.dev/gemini-api/docs/thinking>
- DeepSeek thinking mode：<https://api-docs.deepseek.com/guides/thinking_mode/>
- MiniMax OpenAI SDK：<https://platform.minimax.io/docs/api-reference/text-openai-api>
- MiniMax 模型调用：<https://platform.minimaxi.com/docs/guides/text-generation>
- Qwen / DashScope thinking：<https://docs.qwencloud.com/developer-guides/text-generation/thinking>
- Moonshot Kimi 模型参数参考：<https://platform.kimi.com/docs/api/models-overview>
- 智谱 GLM 核心参数：<https://docs.bigmodel.cn/cn/guide/start/concept-param>
- xAI Chat Completions：<https://docs.x.ai/developers/rest-api-reference/inference/chat>
- Groq reasoning：<https://console.groq.com/docs/reasoning>
- Groq API reference：<https://console.groq.com/docs/api-reference>
- OpenRouter reasoning tokens：<https://openrouter.ai/docs/guides/best-practices/reasoning-tokens>
- Mistral chat client reference：<https://github.com/mistralai/client-python/blob/v3.7.0/src/mistralai/client/chat.py>
- Ollama API：<https://github.com/ollama/ollama/blob/main/docs/api.md>
- vLLM reasoning outputs：<https://docs.vllm.ai/en/stable/features/reasoning_outputs/>
- Together reasoning：<https://docs.together.ai/docs/inference/chat/reasoning>
- Fireworks reasoning：<https://docs.fireworks.ai/guides/reasoning>
- Azure OpenAI chat completions：<https://learn.microsoft.com/azure/ai-foundry/reference/rest/chat-create-chat-completion>

---

## 8. 媒体接口参数（参考）

媒体服务商继续通过媒体适配协议（`docs/模型适配协议/README.md`）的预置模板和
`models` 表格配置。以下参数矩阵来自同一轮调研，供扩展媒体服务商模板时对照：

| 厂商 / 能力 | 主要请求参数 |
|---|---|
| OpenAI Images（生成） | `model`、`prompt`、`n`、`size`、`quality`、`background`、`output_format`、`output_compression`、`moderation`、`input_fidelity`、`stream`、`partial_images`、`user`；`dall-e-*` 仍使用 `response_format`、`style` |
| OpenAI Images（编辑） | `model`、`prompt`、`image`（可多张）、`mask`、`size`、`quality`、`background`、`output_format`、`input_fidelity`、`n` |
| OpenAI Audio Speech | `model`、`input`、`voice`、`instructions`、`response_format`、`speed`、`stream_format` |
| OpenAI Audio Transcriptions | `file`、`model`、`language`、`prompt`、`response_format`、`temperature`、`timestamp_granularities[]`、`stream`、`chunking_strategy`、`include` |
| OpenAI Audio Translations | `file`、`model`、`prompt`、`response_format`、`temperature` |
| Google Gemini Veo（`generateVideos`） | `model`、`prompt`、`image`（首帧）、`lastFrame`、`referenceImages`、`video`（续写）、`aspectRatio`（`16:9` / `9:16`）、`durationSeconds`（`4` / `6` / `8`）、`resolution`（`720p` / `1080p`）、`personGeneration`、`negativePrompt`、`seed`、`numberOfVideos`、`fps` |
| Google Gemini Imagen | `prompt`、`aspectRatio`、`imageSize`、`personGeneration`、`safetySetting`、`sampleCount`、`seed` |
| MiniMax 视频（H3 / Hailuo） | `model`、`prompt`、`first_frame_image`、`last_frame_image`、`prompt_optimizer`、`fast_pretreatment`、`duration`（`6` / `10` 或 `4`–`15` 按模型）、`resolution`（`768P` / `1080P` / `2K` 按模型） |
| MiniMax 图片 | `prompt`、`n`、`seed`、`style`、`prompt_optimizer`、`aspect_ratio`（由客户端 `size` 映射）、`response_format` |
| MiniMax 语音 / 转写 | 语音：`model`、`text`、`voice_setting`（`voice_id` / `speed` 等）、`audio_setting`；转写：`file`、`model`、`language`（以请求头传递）；翻译：`file`、`model` |
| OpenAI 兼容视频（通用模板） | `model`、`prompt`、`n`、`size`、`duration`；异步模板另带 `taskId` 轮询 |

> 媒体能力的客户端端点统一为 OpenAI 形状（`/v1/images/*`、`/v1/videos/generations`、
> `/v1/audio/*`），具体厂商字段由媒体协议 spec 的 `request` 映射负责转换；这与文本
> 协议模式无关。

### 媒体参考来源

- OpenAI Images：<https://developers.openai.com/api/reference/resources/images/methods/generate>
- OpenAI Audio：<https://platform.openai.com/docs/api-reference/audio>
- Google Veo 视频生成：<https://ai.google.dev/gemini-api/docs/veo>
- Google Veo 参数（`VideoGenerationModelParams`）：<https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/rest/Shared.Types/VideoGenerationModelParams>
- Google Imagen：<https://ai.google.dev/gemini-api/docs/imagen>
- MiniMax 视频生成：<https://platform.minimaxi.com/docs/guides/video-generation>
- MiniMax 图生视频 API：<https://platform.minimax.io/docs/api-reference/video-generation-i2v.md>
- MiniMax 首尾帧视频 API：<https://platform.minimax.io/docs/api-reference/video-generation-fl2v.md>
