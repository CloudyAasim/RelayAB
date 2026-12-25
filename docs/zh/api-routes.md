# API 路由详细规范

> 路径相对于部署根域名（如 `https://relay.example.com`）。
>
> **两套信封，按面划分，不要混用：**
> - **OpenAI 兼容面**（`/v1/*`）用 OpenAI 自己的形状：失败是
>   `{ "error": { "message", "type", "code" } }`，成功是 OpenAI 的对象
>   （`{"object":"list","data":[...]}` 等）。带 `type` 是为了让按 OpenAI 约定
>   写客户端的代码能按 `error.type` 分支——只给 `code` 的话它读到的是
>   `undefined`。
> - **Session 面**（`/api/*`）用本项目自己的形状：
>   `{ ok: true, data: ... }` 或 `{ ok: false, error: { code, message } }`。
>
> `code` 在两面里都保持原样，没有被重命名——已经在按 `code` 判断的客户端
> 不会因为这次改动而失效，`type` 是新增信息。

---

## 1. 公开代理接口

> 实现说明：这些客户端可见路径（`/v1/*`）由 Next.js Route Handlers 直接处理。
> 支持两种路径格式：
> - `/v1/*` （推荐，直接访问）
> - `/api/v1/*` （兼容旧版）

### 1.1 `POST /v1/chat/completions`

**用途**：OpenAI Chat Completions 兼容端点。

**请求头**：
```
Authorization: Bearer sk-relay-xxxxxxxxxxxxxxxxxxxxxxxxxxxx
Content-Type: application/json
```

**请求体**（OpenAI 标准）：
```json
{
  "model": "gpt-4o-mini",
  "messages": [{"role": "user", "content": "Hi"}],
  "temperature": 0.7,
  "stream": false
}
```

**响应（非流式）**：
```json
{
  "id": "chatcmpl-xxx",
  "object": "chat.completion",
  "created": 1695273600,
  "model": "gpt-4o-mini",
  "choices": [{"index": 0, "message": {"role": "assistant", "content": "..."}, "finish_reason": "stop"}],
  "usage": {"prompt_tokens": 10, "completion_tokens": 20, "total_tokens": 30}
}
```

**上游行为**：
本端点由 Provider 的**路由表**（`surface_routes`）里 `openai-chat` 那一行决定怎么走。
这一行只有三种可能：

- **不支持**：这条 Provider 不接这个端点，不进候选。
- **原样透传**：请求原样发给上游的 `<provider.baseUrl>/chat/completions`，答案原样
  回来。只有厂商自己就发布 Chat Completions 时才成立。
- **路由到 X**（`chat` / `responses` / `anthropic` / `gemini`）：网关把请求改写成 X 的
  形状发到 X 的端点，再把答案改回 Chat 结构。

所以 Chat 客户端可以由 Responses 厂商服务，反过来也一样 —— 这两种方言之间是有转换
的。路由表出现之前写入的行没有这张表，它的路由按旧列推导：Chat 面仍然走厂商的
`/chat/completions`（Chat 请求体不能发给 Responses 端点）。

**错误响应体**（`/v1/*` 全部适用，含下面所有公开代理端点）：
```json
{ "error": { "message": "积分 balance exhausted for this account",
             "type": "insufficient_quota",
             "code": "quota_exceeded_credits" } }
```
`type` 由 HTTP 状态码推导，不是逐个 code 登记的——这样它不可能和状态码走偏。
唯一的例外是配额耗尽：它是 429，但类型是 `insufficient_quota` 而不是
`rate_limit_error`。客户端若对 429 做退避重试，面对一个不会自己恢复的额度池
就会永远重试下去，所以这两件事必须区分开。

**错误码**：
| HTTP | type | code | 含义 |
|---|---|---|---|
| 401 | `authentication_error` | `unauthorized` | 缺少/无效 Bearer |
| 403 | `permission_error` | `key_disabled` | Key 已禁用 |
| 403 | `permission_error` | `key_force_disabled` | 该 Key 已被管理员强制停用，用户无法自行重新启用 |
| 403 | `permission_error` | `key_expired` | Key 已过期 |
| 403 | `permission_error` | `model_not_allowed` | 该 Key 不允许此模型 |
| 400 | `invalid_request_error` | `model_not_mapped` | 没有任何 Provider 支持此客户端模型 |
| 400 | `invalid_request_error` | `missing_model` | 请求体缺少 `model` 字段 |
| **429** | **`insufficient_quota`** | `quota_exceeded_credits` | 积分不足 |
| **429** | **`insufficient_quota`** | `quota_exceeded_tokens` | 账号的 token 配额已用尽（`quotaType: "tokens"`） |
| 502 | `server_error` | `upstream_error` | 上游调用失败 |
| 500 | `server_error` | `internal_error` | 系统错误 |

> 配额耗尽用的是 **429 而不是 403**：403 读作「你无权这样做」，那是一个不同的问题、
> 不同的补救方式——客户端拿到 403 永远不会想到去充值。

**余额响应头**：`/v1/*` 的每个响应都附带调用方账号的额度状态。
```
x-ratelimit-limit: 500000          # 额度池上限（0 = 尚未分配，不是「余额为 0」）
x-ratelimit-remaining: 487655      # 剩余，下限为 0（超支读作 0，不出现负数）
x-ratelimit-unit: credits          # 单位；quotaType 为 tokens 时这里就是 tokens
```
它回答的是「**刚才那次调用之后**还剩多少」，数字在响应时刻读取，所以不会陈旧。
要在调用**之前**问「我还有多少」，用下面的 `GET /v1/credits`——响应头只有先发起
一次调用才会存在。

只有一个池，所以只有一对数字。OpenAI 把单位写进头名（`-requests` / `-tokens`），
那是因为它同时限制请求数和 token 数；这里照抄会是为一个不存在的问题付费，客户端
仍然得先知道该看哪个头，所以直接用 `x-ratelimit-unit` 说明。

---

### 1.1.1 `GET /v1/credits`

**用途**：查询调用方账号的额度池。

**鉴权**：`Authorization: Bearer sk-relay-…`，与其它 `/v1/*` 端点同一把密钥。
**任何一把有效密钥都能查**——额度池属于账号而不是密钥，所以不存在「哪一种密钥
可以查余额」这个问题（MiniMax 需要显式区分 Subscription Key 与按量计费 Key）。

**响应**：
```json
{
  "object": "credit_balance",
  "is_available": true,
  "unit": "credits",
  "scale": 1000,
  "limit": 500000,
  "used": 12345,
  "remaining": 487655
}
```

| 字段 | 含义 |
|---|---|
| `is_available` | **是否还有可花的**——直接可用于判断要不要发这次请求 |
| `unit` | `credits` 或 `tokens`；账号可以按 token 计量，只给数字无从判断 |
| `scale` | 多少个存储单位等于一个 `unit`，客户端据此换算，不必硬编码 |
| `limit` | 额度池上限；`0` 表示**尚未分配**，不是「余额为 0」 |
| `used` | 已消耗 |
| `remaining` | 剩余，下限为 0（超支读作 0，不出现负数） |

**几点设计取舍**：

- **`is_available` 才是这个端点存在的理由。** 没有它，客户端要自己拿 `remaining`
  去比一个阈值、再自己判断单位——那正是「把已经算好的答案推回给调用方拼」。
  DeepSeek 的 `GET /user/balance` 出于同样原因返回这个字段。
- **额度不足不构成拒绝的理由。** 这个端点会跳过配额检查（`skipQuotaCheck`）：
  问余额不花钱，所以一个用完的池不该把人挡在门外——否则它恰恰在唯一有用的那个
  状态下无法回答。其他检查照常生效：已禁用或已过期的密钥一样读不到。
- **没有 `reset_time`。** MiniMax 的配额端点带重置时间，因为它的是 5 小时滚动 +
  周窗口。本项目的池是一次性分配、没有窗口，因此没有可报的重置时间；加一个
  恒为 null 的字段只是仪式。
- **不是数组。** DeepSeek 返回 `balance_infos` 数组是因为它有 CNY 和 USD 两种
  币种。本项目只有一个池，`quotaType` 的两个取值是同一个池的两种计量方式，不是
  两种余额。
- **数值是瞬时快照。** 并发请求可以在两次读之间花掉同一个池——这是「问一个共享
  账户」固有的，不是这个端点能安排掉的。

#### 供 CCSwitch 这类工具使用的提取器模板

CCSwitch 用一段模板描述「去哪查余额、怎么从响应里取值」。换成这个接口有三处和
DeepSeek 的模板不同，照抄会读不到数字：

```js
({
  request: {
    url: "{{baseUrl}}/v1/credits",
    method: "GET",
    headers: { "Authorization": "Bearer {{apiKey}}" }
  },
  extractor: function(response) {
    var scale = typeof response.scale === "number" ? response.scale : 1000;
    var has = typeof response.remaining === "number";
    return {
      isValid: has,
      remaining: has ? response.remaining / scale : null,
      unit: response.unit || "credits"
    };
  }
})
```

- **`isValid` 是「读到余额了吗」，不是「还有钱吗」。** 额度用完也是一次有效读取，
  只是 `remaining` 为 0；报成 invalid 会让人去查密钥，而问题在充值。DeepSeek 模板
  里的 `is_available || true` 恒为真，永远报有效——那不是判断，是句多余的话。
- **`remaining` 是 0.001 积分的整数单位。** 上面的模板除以 `scale` 返回人能读的
  数；工具若拿它做比较或累加、要原始整数，去掉那次除法即可，但两种必须和 `unit`
  对得上。
- **`baseUrl` 不要带 `/v1`。** 约定是基址=主机根、路径自带版本；若工具的 `baseUrl`
  本身已经是 `…/v1`，这里要改成 `{{baseUrl}}/credits`，否则拼成 `/v1/v1/credits`。

---

### 1.2 `POST /v1/responses`

**用途**：OpenAI Responses API 兼容端点。

**请求头**：
```
Authorization: Bearer sk-relay-xxxxxxxxxxxxxxxxxxxxxxxxxxxx
Content-Type: application/json
```

**请求体**（OpenAI 标准）：
```json
{
  "model": "gpt-4o-mini",
  "input": "Hello, how are you?",
  "stream": false
}
```

或使用数组格式：
```json
{
  "model": "gpt-4o-mini",
  "input": [
    {"type": "input_text", "content": "Hello"}
  ],
  "stream": false
}
```

**响应**：
```json
{
  "id": "resp_xxx",
  "object": "response",
  "status": "completed",
  "model": "gpt-4o-mini",
  "output": [
    {
      "id": "msg_xxx",
      "type": "message",
      "status": "completed",
      "role": "assistant",
      "content": [{"type": "output_text", "text": "...", "annotations": []}]
    }
  ],
  "output_text": "...",
  "usage": {"input_tokens": 10, "output_tokens": 20, "total_tokens": 30}
}
```

**上游行为与协议转换**：
路由表里 `openai-responses` 那一行说什么，就怎么走：

- **不支持** → 这条 Provider 不接这个端点。
- **原样透传** → 原样转发到 `<baseUrl>/responses`（厂商自己就发布 Responses）。
- **路由到 `responses`** → 请求改写成 Responses 形状发到 `<baseUrl>/responses`，
  答案再转回上面的 Responses 结构。
- **路由到 `chat`** → 先转成 Chat 请求体调用 `<baseUrl>/chat/completions`，
  再把 Chat 响应转回上面的 Responses 结构。
- **路由到 `anthropic`** → 转成 Anthropic Messages 请求调用 `<baseUrl>/v1/messages`
  （或该行自己的 Anthropic 基址），再转回 Responses 结构。
- **路由到 `gemini`** → 转成 Gemini 请求调用
  `<baseUrl>/models/<模型名>:generateContent`（密钥走 `x-goog-api-key`），
  再把 `candidates` 转回 Responses 结构。

**用量字段兼容**：不同上游对 usage 的命名不同。Chat Completions 用
`prompt_tokens` / `completion_tokens`，Responses 与 Anthropic 用
`input_tokens` / `output_tokens`。代理两种都会识别，内部统一记录为
`promptTokens` / `completionTokens`。

**流式**：客户端带 `stream: true` 时，网关会向上游要流，把上游的帧翻译成客户端
要的那一套（Responses / Chat Completions / Gemini 各有自己的帧形状，见
`src/lib/protocol/stream-frames.ts`），文字逐块到达 —— 转换不会把流变成一次性返回。

---

### 1.3 `GET /v1/models`

**用途**：返回该 API Key 可访问的模型列表。

**列表内容** = 管理员启用的服务商所暴露的模型 **∩ 账号白名单 ∩ Key 白名单**（见
[architecture §6.3](architecture.md)）。也就是说：**列出来的模型一定能调**；没列出来的模型
调了会被 `403 model_not_allowed` 拒绝。`GET /anthropic/v1/models` 是同一套规则，只是不列媒体模型。

**响应**：
```json
{
  "object": "list",
  "data": [
    {
      "id": "gpt-4o-mini",
      "object": "model",
      "created": 1695273600,
      "owned_by": "relayab",
      "name": "GPT-4o mini",
      "context_length": 128000,
      "max_output_tokens": 16384,
      "reasoning_levels": ["low", "high"],
      "top_provider": { "context_length": 128000, "max_completion_tokens": 16384 },
      "relay": { "kind": "chat" }
    }
  ]
}
```

除 OpenAI 标准字段外，聊天模型还会带上管理员在「模型配置」里声明的参数：`context_length`、`max_output_tokens`、`reasoning_levels`，以及 OpenRouter / AMD Token Factory 风格的 `top_provider.context_length` / `top_provider.max_completion_tokens`（`name`、`description` 来自模型备注）。这些是扩展字段，OpenAI SDK 会忽略未知字段；RelayAB 作为上游时也会自动识别它们。

---

### 1.4 `POST /anthropic/v1/messages`

**用途**：Anthropic Messages 兼容端点。

**请求头**（两种鉴权方式都支持）：
```
x-api-key: sk-relay-xxx            # Anthropic SDK / Claude Code 使用这个
# 或
Authorization: Bearer sk-relay-xxx # OpenAI 风格客户端

anthropic-version: 2023-06-01
Content-Type: application/json
```

**请求体**（Anthropic 标准）：
```json
{
  "model": "claude-3-5-sonnet-20241022",
  "max_tokens": 1024,
  "messages": [{"role": "user", "content": "Hi"}]
}
```

**响应**：标准 Anthropic Messages 响应格式。

**Provider 选择**：候选是在路由表里回答了 `anthropic-messages` 这一面的 Provider，
按 `priority` 升序取第一个。这一面只有三种可能：

- **不支持** → 这条 Provider 不接这个端点。
- **原样透传** → 请求原样发给厂商自己的 `/v1/messages`（用该行的 Anthropic 基址；
  留空则由 `baseUrl` 推导，去掉结尾的 `/v1`）。
- **路由到 X** → 网关把请求改写成 X 的形状发到 X 的端点，再把答案改回 Anthropic 结构。

> 注意 Anthropic 基址与 `baseUrl` 是两回事。比如 MiniMax 的 OpenAI 基址是
> `https://api.minimaxi.com/v1`，而 Anthropic 基址是 `https://api.minimaxi.com/anthropic`，
> 两者不能混用；只有 Anthropic 面**原样透传**时才会用到后者。配置步骤见
> [architecture.md §7.5](architecture.md#75-新增一条-anthropic-provider)。

---

### 1.5 `GET /healthz`

**用途**：健康检查，无需鉴权。

**响应**：
```json
{ "ok": true, "data": { "status": "ok", "version": "0.1.0" } }
```

---

### 1.6 其它模型调用端点

对话之外的几个模型调用。它们共用同一把密钥、同一套错误信封与余额头，形状是
OpenAI 自己的形状，所以客户端不用为它们写第二套解析。

| 端点 | 用途 | 上游 | 计费 |
| --- | --- | --- | --- |
| `POST /v1/embeddings` | 向量化 | `<baseUrl>/embeddings` | 只算输入 token（没有输出） |
| `POST /v1/rerank` | 重排（Cohere 与 Jina 两种方言） | `<baseUrl>/rerank` | 输入 token + 上游报出的输出 token |
| `POST /v1/moderations` | 内容审核 | `<baseUrl>/moderations` | 输入 token（上游不报用量，按估算） |
| `POST /v1/audio/translations` | 语音翻译（multipart） | 媒体规格的路径 | 按件 |

**没有对应上游的，就不接**：Anthropic Messages 协议没有 `/embeddings`、
`/rerank`、`/moderations`，所以 Anthropic 格式的 Provider 不参与这三个端点的
选路 —— 那里没有可翻译的东西。

### 1.7 Gemini 客户端面

| 端点 | 用途 |
| --- | --- |
| `POST /v1beta/models/{model}:generateContent` | Gemini 对话（请求体是 `contents`） |
| `POST /v1beta/models/{model}:streamGenerateContent` | Gemini 流式对话 |
| `GET /v1beta/models` | Gemini 模型列表（形状是 `models` 数组，名字是 `models/<模型名>`） |

鉴权用 Google 的载体（`x-goog-api-key` 或 `?key=`），OpenAI 形状的也可以。
这些端点由 `next.config.mjs` 里的 rewrite 指向 `/api/v1beta/*` —— **改公开路径
时 rewrite 那一层也要一起提交**。

这一面同样看路由表的 `gemini-generate` 那一行：

- **不支持** → 这条 Provider 不接这个端点。
- **原样透传** → Google 厂商自己的 `generateContent` 端点收到客户端的请求体，
  一个字段都不改（这条直连路径是后加的；以前 Gemini 上游一律经 Responses 枢轴）。
- **路由到 X** → 网关把请求改写成 X 的形状发到 X 的端点，答案再改回 Gemini 的形状。

> **Google 上游有两处不一样**：密钥走 `x-goog-api-key`，值就是密钥本身（没有
> `Bearer` 前缀）；别的厂商一律 `Authorization: Bearer <key>`。模型列表在
> `<baseUrl>/models`（Google 的基址自带 `/v1beta`），不是 `/v1/models` —— 去问
> `/v1/models` 会得到一个读作「这家厂商没有模型列表」的 404。

### 1.8 实时面（WebSocket）

| 端点 | 用途 |
| --- | --- |
| `GET /v1/realtime?model={model}` | Realtime 会话（WebSocket 升级） |

Realtime 是**一条长连接上的事件协议**，不是一问一答。客户端发事件
（`session.update` 改会话设置、`conversation.item.create` 把用户说的话放进会话、
`response.create` 让模型回答），服务端回事件（`response.output_text.delta`
逐段回来，最后是带用量的 `response.done`）。

**这个端点由自定义服务器接管**（`server.mjs`），不是 Next 的路由 —— 路由处理器拿不到
升级请求的 socket（socket 归运行时所有）。所以它**故意没有 `/api/...` 路由文件**：
普通 HTTP 请求会得到 `426 Upgrade Required`，带 `Upgrade: websocket` 头。

网关内部以 Responses 为枢轴：Realtime 事件变成一个 Responses 请求，上游用什么方言
答都行，答案再变回 Realtime 事件 —— 所以**只提供 OpenAI 兼容接口的厂商也能被
Realtime 客户端调到**。**只服务文本**：音频事件（`input_audio_buffer.*`）与 audio
模态会收到明确的 error 事件，而不是被悄悄丢掉。

鉴权用客户 Key（`Authorization: Bearer sk-relay-…`，也收 `x-api-key`）。缺模型 →
`400 missing_model`；没有服务商映射这个模型 → `400 model_not_mapped`。

---

## 2. 管理 API（Session 鉴权）

> 所有 `/api/admin/*` 路由都需 `session.userId` 存在且 `session.role === "admin"`。
> 未授权返回 401 / 403。

### 2.1 认证

#### `POST /api/auth/login`
**请求体**：
```json
{ "username": "alice", "password": "secret" }
```
**响应**：
```json
{ "ok": true, "data": { "user": { "id": "...", "username": "alice", "role": "user" } } }
```
设置 cookie `relay_session`。

#### `POST /api/auth/logout`
清除 cookie。

#### `GET /api/auth/me`
**响应**：
```json
{ "ok": true, "data": { "user": { "id": "...", "username": "alice", "role": "user" } } }
```

---

### 2.2 用户管理

#### `GET /api/admin/users`
查询参数：`?limit=50&cursor=xxx`

> `q` 按用户名或显示名做不区分大小写的子串搜索，并与 `cursor` / `limit` 分页组合生效。

**响应**：
```json
{
  "ok": true,
  "data": {
    "users": [
      {"id": "01J...", "username": "alice", "role": "user", "displayName": "Alice", "createdAt": "..."}
    ],
    "nextCursor": null
  }
}
```

#### `POST /api/admin/users`
**请求体**：
```json
{ "username": "bob", "password": "optional-supplied-value", "role": "user", "displayName": "Bob" }
```

> ⚠️ **完全省略 `password` —— 不要传字符串 `"generate"`。**
> 只有字段**缺失**（`password === undefined`）时才会触发自动生成。
> 你传的任何字符串都会被**原样当作密码**，所以传 `"generate"` 会把这类用户的
> 密码都设成字面量 `generate`。

省略 `password` 时，会生成一个随机密码并在响应中返回一次：

**响应**：
```json
{
  "ok": true,
  "data": {
    "user": {"id": "...", "username": "bob", "role": "user"},
    "generatedPassword": "Ab12-cd34-EF56-gh78"
  }
}
```

#### `PATCH /api/admin/users/[id]`
请求体：`{ displayName?, role?, quotaType?, quotaLimit?, quotaUsed?, maxActiveKeys?, allowedModels? }`

> **用户没有 `disabled` 字段。** 不存在「停用用户」这个功能；管理后台只提供
> 重置密码 / 编辑显示名 / 删除。若想切断某用户，可以改为设置 `quotaLimit: 0`，
> 或者直接删除该用户。

#### `POST /api/admin/users/[id]/reset-password`
生成新随机密码，返回一次。

#### `DELETE /api/admin/users/[id]`
级联删除该用户所有 Key 与日志。

---

### 2.3 Key 管理

#### `GET /api/admin/keys?userId=xxx`
查询参数：`?userId=`（可选，省略则不筛选）和 `enabledOnly=true`（只返回启用的 Key）。

> 参数是 `userId` 和 `enabledOnly` —— **不是** `enabled`，也**不是** `expired`。
> 这两个都不会被读取，传入它们会静默返回所有 Key。

**响应**：
```json
{
  "ok": true,
  "data": {
    "keys": [
      {
        "id": "01J...",
        "userId": "01J...",
        "label": "Alice's Macbook",
        "keyPrefix": "sk-relay-X3K...m2pQ",
        "expiresAt": "2026-12-31T23:59:59.000Z",
        "enabled": true,
        "forceDisabled": false,
        "allowedModels": ["gpt-4o-mini"],
        "createdAt": "...",
        "lastUsedAt": null
      }
    ]
  }
}
```

> **Key 状态说明**：
> - `enabled: true` - 启用状态
> - `enabled: false` - 停用状态（用户可自行启用）
> - `forceDisabled: true` - 强制停用（管理员操作，用户无法自行启用）

#### `POST /api/admin/keys`
**请求体**：
```json
{
  "userId": "01J...",
  "label": "Macbook"
}
```

> Key 创建后默认启用。Key 的额度（积分/配额）由管理员分配给用户，Key 本身不存储额度信息。

**响应**：
```json
{
  "ok": true,
  "data": {
    "key": { /* 同 GET 中的对象 */ },
    "plainKey": "sk-relay-XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
  }
}
```

#### `PATCH /api/admin/keys/[id]`
更新 `label` / `expiresAt` / `allowedModels` / `enabled`。

#### `POST /api/admin/keys/[id]/toggle`
```json
{ "enabled": true }
```
或强制停用：
```json
{ "enabled": false, "forceDisabled": true }
```

#### `DELETE /api/admin/keys/[id]`

---

### 2.4 Provider 管理

#### `GET /api/admin/providers`
#### `POST /api/admin/providers`
```json
{
  "name": "OpenAI 主力",
  "kind": "openai",
  "baseUrl": null,
  "apiKey": "sk-...",
  "modelMapping": {"gpt-4o-mini": "gpt-4o-mini-2024-07-18"},
  "enabled": true,
  "priority": 1
}
```
**响应**：`{ "ok": true, "data": { "provider": { … } } }` —— Provider 对象
**不含** apiKey 明文。（`GET /api/admin/providers` 在同一外层结构里返回
`data.providers` 数组。）

#### `PATCH /api/admin/providers/[id]`
#### `DELETE /api/admin/providers/[id]`

---

### 2.5 用量统计

#### `GET /api/admin/usage`
查询参数：
- `range=today|7d|30d|90d|all|custom`（默认 `all`）
- `from` / `to`：`range=custom` 时的本地日期 `YYYY-MM-DD`（含首含尾）
- `userId`：只看某个账号
- `tzOffset`：时区偏移分钟数，默认 `480`（GMT+8）

管理员可查看全站用量；`range=all` 的总量来自每个密钥的累计计数器，
即使单密钥日志被截断（上限 1000 条）也保持准确。

**响应**：
```json
{
  "ok": true,
  "data": {
    "range": {"key": "7d", "from": "2026-09-20T16:00:00.000Z", "to": "2026-09-27T16:00:00.000Z", "grain": "day"},
    "totals": {"requests": 1, "promptTokens": 1000, "completionTokens": 500, "totalTokens": 1500, "creditsUsed": 2000},
    "breakdown": [{"day": "2026-09-27", "promptTokens": 1000, "completionTokens": 500, "creditsUsed": 2000, "requests": 1}],
    "summary": {"requests": 1, "promptTokens": 1000, "completionTokens": 500, "totalTokens": 1500, "creditsUsed": 2000},
    "series": [{"bucket": "2026-09-27", "requests": 1, "promptTokens": 1000, "completionTokens": 500, "totalTokens": 1500, "creditsUsed": 2000}],
    "byKey": [{"id": "<keyId>", "requests": 1, "totalTokens": 1500, "creditsUsed": 2000}],
    "byModel": [{"id": "deepseek-flash", "requests": 1, "totalTokens": 1500, "creditsUsed": 2000}],
    "byUser": [{"id": "<userId>", "requests": 1, "totalTokens": 1500, "creditsUsed": 2000}],
    "byProvider": [{"id": "<providerId>", "requests": 1, "totalTokens": 1500, "creditsUsed": 2000}]
  }
}
```

> `totals` / `breakdown` 是 v1 兼容字段；管理台「用量」页使用 `summary` / `series` / `by*`。
> 区间数字来自 `usage_buckets`：较早小时的数据会被**合并**成 UTC 日记录（累加所有计数后
> 只删除已并入的那些小时行），所以任何区间在任何粒度上都是完整的，不会因为老化而低估。
> 当区间要求小时粒度、但窗口内已经存在日粒度记录时，响应里的 `range.grain` 会降为 `day`，
> 此时 `series` 的 `bucket` 为 `YYYY-MM-DD`，否则为 `YYYY-MM-DDTHH`。
>
> 性能：区间明细只读 `usage_buckets`（预聚合表），
> 计算结果在 Next 数据缓存中保留约 30 秒，所以快速切换区间/刷新会命中缓存。
> 也就是说接口数据最长可能有约 30 秒的延迟。

#### `GET /api/user/usage`
参数同上（`range` / `from` / `to` / `tzOffset`），范围限定为当前登录账号的所有密钥。
响应字段为 `range` / `summary` / `series` / `byKey` / `byModel` / `byProvider` / `webSearch`
（不含 `byUser`）。

对应的界面：用户 `/dashboard`（用量区块），管理员 `/admin/usage`（可按 `userId` 下钻）。

### 2.6 媒体端点（图片 / 视频 / 语音 / 音乐）

面向 OpenAI 形状的媒体接口，由**声明式适配协议**驱动（详见
[模型适配协议/README.md](../模型适配协议/README.md)）。鉴权与 `/v1/*` 一致（Bearer `sk-relay-…`）。

> **注意：** 媒体适配协议只维护中文版 ——
> [`docs/模型适配协议/README.md`](../模型适配协议/README.md)。

| 端点 | Body | 说明 |
| --- | --- | --- |
| `POST /v1/images/generations` | JSON `{model,prompt,n,size,response_format,seed?}` | 文生图，返回 `{created,data:[{url}|{b64_json}]}` |
| `POST /v1/images/edits` | multipart `image[,image…],prompt,model[,n,size]`（`image` 可重复，1–16 张；`image[]` 同义） | 图生图；每张上传图转成 data URL，作用域里 `$.image` 是第一张、`$.images` 是全部 |
| `POST /v1/videos/generations` | JSON `{model,prompt[,n,size]}` | 异步服务商在引擎内提交+轮询，客户端只收一次响应 |
| `POST /v1/audio/music` | JSON `{model,prompt[,n]}` | 音乐生成 |
| `POST /v1/audio/speech` | JSON `{model,input,voice?,speed?}` | TTS，**原样返回音频字节**（≤25MB 输入限制在 transcriptions） |
| `POST /v1/audio/transcriptions` | multipart `file,model[,language,prompt]` | STT，返回 `{text,id?}` |
| `POST /v1/media/jobs` | JSON `{capability,model,prompt,…}`，`capability` ∈ `image.generate`/`image.edit`/`video.generate`/`music.generate` | **异步任务**：立刻返回 `202` + 任务，不占着连接；`image.edit` 的参考图放 `images`（data URL 或公网 URL，1–16 张） |
| `GET /v1/media/jobs/{id}` | — | 查任务：`status` ∈ `queued`/`running`/`succeeded`/`failed`；成功时 `result` 与同步接口同形（`{created,data:[…]}`） |
| `DELETE /v1/media/jobs/{id}` | — | 取消：排队中的直接失败，运行中的中止上游，`error.code = job_cancelled` |
| `ANY /v1/raw/[provider]/[...path]` | 厂商原生 body / query（附加 `?model=`） | **原样透传**：方法、路径、query、body、响应都原样转发，只注入该服务商的密钥。`?model=` 必填（白名单 + 计费）；提交（非 GET）2xx 计一次费，轮询不计 |
> `/v1/raw` 是否开放由服务商的**接入模式**决定：`模板预设`（preset）与 `自定义协议`（custom）关闭，走 spec 路由；`原样透传`（passthrough）开放，并可选择路径前缀白名单收窄范围（`/v1/videos` 放行 `/v1/videos/up_1`，不放行 `/v1/videos-admin`）；留空白名单表示不限制。旧值由迁移 v11 折叠：`spec`/`advanced`/`simple` → `custom`，`restricted` → `passthrough`。

> **重启后**：已经到达上游的任务（spec 里有 `async.poll`）会**继续轮询**到出结果 —— 上游任务不会因为我们重启而停下。没到达上游的任务、以及同步厂商（没有上游任务可续）会标成 `failed` / `job_interrupted`，需要重新提交。
| `GET /v1/audio/voices` | 无 | 列出本部署可用的音色（见 §2.6.1） |

#### `GET /v1/audio/voices`

**这是 RelayAB 自己加的接口，不是 OpenAI 的接口。** OpenAI 根本没有音色列表接口——它的音色是
`voice` 参数里的一个类型联合，没有东西可拉。这里借用的只是它的**信封**
`{object:"list",data:[…]}`，好让已经在解析列表响应的客户端不必再写一套解析器；形状本身与
OpenAI 无关。

响应：

```json
{
  "object": "list",
  "data": [
    {
      "id": "English_Trustworth_Man",
      "name": "Trustworthy Man",
      "description": "Calm,Male",
      "models": null,
      "source": "vendor",
      "narrowedBy": null,
      "provider": "mp_2f1a…:speech-2.8-hd"
    }
  ],
  "unavailable": [{ "provider": "MiniMax Speech", "reason": "upstream_unreachable: fetch failed" }]
}
```

`data[]` 每项：

| 字段 | 含义 |
| --- | --- |
| `id` | 传给 `voice` 的值 |
| `name` / `description` | 厂商给的名字与描述；没给就是 `null`（不会编造） |
| `models` | 这个音色可用的**客户端模型名**列表。`null` = **没有被收窄**，即该 spec 服务的每个模型都能用——这与「不知道」不同 |
| `source` | `vendor`（厂商接口返回）或 `declared`（运营者在 spec 里写死的） |
| `narrowedBy` | `models` 是谁给的：`vendor` / `declared` / `null`（没人给） |
| `provider` | 该条来自哪个 spec：`服务商 id:客户端模型名`（没有则回落到 displayName）。同一服务商有多份 spec 时不会悄悄合并 |

两种来源都是**一等来源**，不是主备：MiniMax 有 `POST /v1/get_voice`（返回 `system_voice` /
`voice_cloning` / `voice_generation` 三个分桶，是账号真实音色库，克隆音色首次使用后才出现），
OpenAI 则**没有**任何列表接口，只能在 spec 里声明。同一 id 两边都有时以厂商为准，
`models` 也以厂商的收窄为准。

`unavailable[]` 是**读不到**的服务商（名称 + 原因）。它存在的理由：读不到如果不报，客户端看到
的 `data: []` 会理解成「这个账号没有音色」，并缓存下来。失败不会被缓存，下次调用会重试，
所以厂商恢复后立刻能读到。

其余规则：

- **不扣费。** 它不产生任何产物，因此不结算；响应里的 `x-ratelimit-*` 与其他 `/v1/*` 一致。
  唯一的出网请求是各厂商自己的音色列表（读操作），且**每个服务商缓存 5 分钟**（进程内），
  过期按服务器时钟判断。
- **不校验额度余额。** 与 `/v1/credits` 同理：读不花钱，空池不能成为拒绝的理由——而
  「我现在能用什么音色」恰恰是在余额快用完时才会被问的问题。
- 鉴权与其他媒体端点一致（Bearer `sk-relay-…`）。

管理端点（仅管理员）：

| 端点 | 说明 |
| --- | --- |
| `GET/POST /api/admin/media-providers` | 列出 / 新建媒体服务商（含 spec，保存时校验） |
| `GET/PATCH/DELETE /api/admin/media-providers/[id]` | 查看 / 改（含替换 spec）/ 删除 |

计费：`models[客户端模型名].pricePerItem × 成功件数`（`pricePerItem` 是**每件多少整数积分**，内部按 0.001 积分单位存储），
失败或被内容安全拦截不计费；媒体一律扣积分。用量行记录 `images` 与 `capability`。

模型发现：媒体模型只出现在 `GET /v1/models`（带 `relay` 元数据），**不出现在**
`GET /anthropic/v1/models`。

### 2.7 路由别名

`next.config.ts` 会把公开路径 rewrite 到内部的 `/api` 树，因此以下路径各自都能
通过**两**条路径访问：

| 公开路径 | 内部路径 |
| --- | --- |
| `/v1/*` | `/api/v1/*` |
| `/anthropic/*` | `/api/anthropic/*` |

`/api/admin/*`、`/api/user/*` 和 `/api/auth/*` 下的所有内容只能通过其 `/api/...`
路径访问。

### 2.8 上文未覆盖的其他路由

| 路由 | 用途 |
| --- | --- |
| `GET /api/config` | 欢迎页与文档页使用的公开运行时配置 |
| `POST /api/auth/change-password` | 自助修改密码（当前密码 + 新密码两次） |
| `GET /api/admin/settings` | 实例级设置 |
| `POST /api/admin/providers/probe` | 在保存 Provider 前探测上游端点 |
| `GET /api/admin/providers/[id]/models` | 拉取上游提供的模型列表 |
| `POST /api/admin/providers/[id]/test` | 测试与已保存 Provider 的连通性 |
| `POST /api/admin/users/[id]/delete-form` | 删除用户（HTML 表单提交，303 重定向回列表） |
| `GET /api/user/keys` · `GET/PATCH/DELETE /api/user/keys/[id]` | 用户自己的 Key 管理 |
| `GET /api/user/profile` | 已登录用户的个人资料 |
| `POST/GET /v1/search` | 计费网页搜索（Bearer `sk-relay-…`），按次固定扣费。可用 `service` 字段点名要站点的哪一个搜索服务；不点名时由管理员指定的默认服务应答。`count` 是 `limit` 的别名，`need_content: true` 会向搜索服务要网页正文。**搜不到结果不扣费** |
| `POST /v1/tools/search` | `/v1/search` 的另一个名字：同一个接口、同一个价格 |
| `POST /v1/fetch` | 抓一个网页，返回 Markdown 正文（Bearer 鉴权，**不计费**）；`/v1/tools/fetch` 是同一个接口 |
| `GET /v1/search/services` | 站点的搜索服务目录（和 `GET /v1/models` 一个道理），`id` 就是搜索请求里 `service` 字段能写的名字 |
| `GET/PUT /api/admin/search` | 读取 / 保存网页搜索**环境回退价格**，以及**默认搜索服务**（总开关已并入各服务商行的 `enabled`） |
| `GET/POST /api/admin/search-providers` | 列出 / 新建搜索后端（SearXNG、Tavily、Brave），每条带自己的每次调用价格与**客户端可见名称** |
| `GET/PATCH/DELETE /api/admin/search-providers/[id]` | 查看 / 修改 / 删除单个后端；`apiKey` 留空表示保留原密钥。**默认服务是在这里指定的**，面板上默认的那一行带「默认」标记 |
| `POST /api/admin/search-providers/[id]/test` | 用该后端跑一次查询；**照常计费**（面板上的测试按钮也走同一套结算），停用状态下也能测 |

---

## 3. 中间件行为

### 3.1 `middleware.ts`

> **中间件不做任何鉴权。** 本文档早先的版本声称它会检查 session cookie 并重定向到
> `/login`；它从未这样做过。每个管理路由都在处理函数内部自己做 session 检查
> （`src/lib/auth/session.ts` 里的 `requireAdmin` / `requireUser`），session 缺失时
> 返回 `403 forbidden` —— 而不是 302。中间件只处理跨领域的请求关注点：

1. **路径归一化** —— 折叠重复的 `/v1/` 前缀，这是 OnlyOffice 的 OpenAI 模板在
   base URL 已经以 `/v1` 结尾时产生的情况（`/v1/v1/models` → `/v1/models`）。
2. **CORS** —— 应答预检 `OPTIONS` 请求，并为公开的 `/v1/*` 与 `/anthropic/*`
   路径打上 CORS 响应头，使浏览器端客户端能读取响应。
3. **`Cache-Control: no-store`** —— 作用于 `/api/auth*`、`/api/admin*` 和
   `/api/user*` 的响应，作为纵深防御（处理函数本身也会读取 cookie）。
4. **用量视图 cookie** —— 记住用量页面上最近使用的 range/scope/metric，并在 URL
   不带视图参数时重放它。
5. **未知 `/docs` slug** —— 重定向到文档索引。

公开资源与静态资源会提前返回。

### 3.2 错误处理
所有未捕获异常 → 500 `{ ok: false, error: { code: "internal_error" } }`。

> 这一条只适用于 **Session 面**。`/v1/*` 上的未捕获异常同样是 500，但响应体是
> `{ "error": { "message", "type": "server_error", "code": "internal_error" } }`。

---

## 4. 客户端配置示例

### OpenAI SDK 配置
```javascript
import OpenAI from 'openai';

const client = new OpenAI({
  apiKey: 'sk-relay-xxxxxxxxxxxxxxxxxxxxxxxxxxxx',
  baseURL: 'https://your-domain.com/v1'
});
```

### Anthropic SDK 配置
```javascript
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic({
  apiKey: 'sk-relay-xxxxxxxxxxxxxxxxxxxxxxxxxxxx',
  // SDK 会请求 `${baseURL}/v1/messages`，所以这里只写到 /anthropic
  baseURL: 'https://your-domain.com/anthropic'
});
```

### 模型名从哪来

客户端能用的模型名 = 管理员在 Provider 的 `modelMapping` 里配置的**左列**。
用 `GET /v1/models` 可以看到完整列表，直接照抄即可。

这些名字只是别名，不代表上游厂商。请优先使用上游的真实模型名
（例如 `MiniMax-M3`），不要为了让某个客户端跑起来而写成
`claude-sonnet-4-6` 之类——这些名字会暴露给所有用户，也会进用量日志。
如果客户端支持指定模型（如 Claude Code 的 `ANTHROPIC_MODEL`），改客户端即可。

### Responses API 配置（Codex 等）

```toml
model_provider = "custom"
model = "MiniMax-M3"
wire_api = "responses"

[model_providers.custom]
name = "custom"
wire_api = "responses"
base_url = "https://your-domain.com/v1"
experimental_bearer_token = "sk-relay-xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
```
