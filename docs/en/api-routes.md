# API Route Reference

> Paths are relative to the deployment root domain (e.g. `https://relay.example.com`).
>
> **Two envelopes, split by surface. Do not mix them up.**
> - The **OpenAI-compatible surface** (`/v1/*`) uses OpenAI's own shapes: a failure is
>   `{ "error": { "message", "type", "code" } }`, and a success is an OpenAI object
>   (`{"object":"list","data":[…]}`, etc.). The `type` field is what lets a client
>   written against the OpenAI contract branch on `error.type`; given only `code` it
>   reads `undefined` and cannot tell one failure from another.
> - The **session surface** (`/api/*`) keeps this project's own shapes:
>   `{ ok: true, data: ... }` and `{ ok: false, error: { code, message } }`.
>
> `code` is unchanged on both surfaces — nothing was renamed, so a client already
> branching on it keeps working. `type` is additional information.

---

## 1. Public Proxy Endpoints

> Implementation note: these client-visible paths (`/v1/*`) are handled directly by Next.js Route Handlers.
> Two path prefixes are supported:
> - `/v1/*` (recommended, use this directly)
> - `/api/v1/*` (kept for backwards compatibility)

### 1.1 `POST /v1/chat/completions`

**Purpose**: OpenAI Chat Completions compatible endpoint.

**Request headers**:
```
Authorization: Bearer sk-relay-xxxxxxxxxxxxxxxxxxxxxxxxxxxx
Content-Type: application/json
```

**Request body** (OpenAI standard):
```json
{
  "model": "gpt-4o-mini",
  "messages": [{"role": "user", "content": "Hi"}],
  "temperature": 0.7,
  "stream": false
}
```

**Response (non-streaming)**:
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

**Upstream behaviour**:
this endpoint is decided by the provider's **route table** (`surface_routes`), in the
`openai-chat` row. That row says one of three things:

- **Not served** — this provider does not answer this endpoint, so it is not a
  candidate.
- **Passed through** — the request goes out to `<provider.baseUrl>/chat/completions`
  in the shape it arrived in, and the answer comes back in that shape. That is only
  correct when the vendor publishes Chat Completions itself.
- **Routed to X** (`chat` / `responses` / `anthropic` / `gemini`) — the gateway
  rewrites the request into X's shape, sends it to X's endpoint, and rewrites the
  answer back into the Chat structure.

So a Chat client can be served by a Responses vendor and the other way round — the
two dialects are converted into one another. Rows written before the route table
existed have no table: their routing is derived from the old columns, and their
Chat surface still goes to the vendor's `/chat/completions` (a Chat body must not
be posted to the Responses endpoint).

**Error body** (applies to every `/v1/*` endpoint, including all the public proxy
ones below):
```json
{ "error": { "message": "积分 balance exhausted for this account",
             "type": "insufficient_quota",
             "code": "quota_exceeded_credits" } }
```
`type` is derived from the HTTP status rather than registered per code, so it cannot
drift away from the status. There is one exception, and it is why this is not pure
arithmetic: an exhausted pool is a 429, but it is not rate limiting and must not read
as such. A client that backs off and retries a 429 will retry forever against a pool
that is not coming back, so that case is `insufficient_quota`.

**Error codes**:

| HTTP | type | code | Meaning |
| --- | --- | --- | --- |
| 401 | `authentication_error` | `unauthorized` | Missing or invalid Bearer token |
| 403 | `permission_error` | `key_disabled` | The key is disabled |
| 403 | `permission_error` | `key_force_disabled` | The key was disabled by an admin; the user cannot re-enable it |
| 403 | `permission_error` | `key_expired` | The key has expired |
| 403 | `permission_error` | `model_not_allowed` | This key is not allowed to use this model |
| 400 | `invalid_request_error` | `model_not_mapped` | No provider supports this client model |
| 400 | `invalid_request_error` | `missing_model` | The request body has no `model` field |
| **429** | **`insufficient_quota`** | `quota_exceeded_credits` | The account's credit pool is exhausted |
| **429** | **`insufficient_quota`** | `quota_exceeded_tokens` | The account's token quota is exhausted (`quotaType: "tokens"`) |
| 502 | `server_error` | `upstream_error` | The upstream call failed |
| 500 | `server_error` | `internal_error` | System error |

> An exhausted pool is a **429, not a 403**. A 403 reads as "you are not allowed to",
> which is a different problem with a different remedy — a client handed one will never
> think to top up.

**Balance headers**: every `/v1/*` response carries the calling account's quota state.
```
x-ratelimit-limit: 500000          # the pool's size (0 = never granted, not "balance 0")
x-ratelimit-remaining: 487655      # remaining, floored at 0 — an overspent pool reads 0, never negative
x-ratelimit-unit: credits          # the unit; reads "tokens" when quotaType is tokens
```
They answer "how much is left **after the call you just made**", read at response time
so they cannot go stale. To ask "how much do I have" **before** making a call, use
`GET /v1/credits` below — the header only exists once you have made a request.

There is one pool, so there is one pair of numbers. OpenAI spells the unit into the
header name (`-requests` / `-tokens`) because it enforces two independent limits at
once; copying that here would pay for a problem this deployment does not have, and a
client would still have to know which header to look at, so `x-ratelimit-unit` says it
plainly instead.

---

### 1.1.1 `GET /v1/credits`

**Purpose**: read the calling account's quota pool.

**Auth**: `Authorization: Bearer sk-relay-…` — the same key as every other `/v1/*`
endpoint. **Any valid key may ask.** The pool belongs to the account, not to the key, so
there is no "which kind of key may read the balance" question to answer (MiniMax has to
distinguish a Subscription Key from a pay-as-you-go key; it costs us nothing).

**Response**:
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

| Field | Meaning |
| --- | --- |
| `is_available` | **Whether there is anything left to spend** — directly actionable |
| `unit` | `credits` or `tokens`; an account can be metered in tokens, and a bare figure does not say which |
| `scale` | Stored units per `unit`, so a client formats correctly without hardcoding it |
| `limit` | The pool's size; `0` means **never granted**, not a balance of zero |
| `used` | Consumed so far |
| `remaining` | Remaining, floored at 0 — an overspent pool reads 0, never negative |

**Design notes**:

- **`is_available` is the reason this endpoint exists.** Without it a client has to
  threshold `remaining` itself and reason about a unit it has to know — handing back an
  answer the server already has. DeepSeek's `GET /user/balance` returns the same field
  for the same reason.
- **An exhausted pool is not a reason to refuse.** This endpoint skips the quota check
  (`skipQuotaCheck`): asking the balance spends nothing, so an empty pool must not lock
  the caller out — otherwise the endpoint is unreachable in the one state it exists to
  report. The other checks still apply: a disabled or expired key reads nothing either.
- **No `reset_time`.** MiniMax's quota endpoint carries reset times because its quota is
  a 5-hour rolling window plus a weekly one. This deployment's pool is a single
  allocation with no window, so there is no reset time to report; a field that is always
  null would be ceremony.
- **Not an array.** DeepSeek returns `balance_infos` as an array because it holds CNY and
  USD. There is one pool here, and the two `quotaType` values are two ways of metering
  that same pool, not two balances.
- **The figures are a snapshot.** A concurrent request can spend from the same pool
  between two reads. That is inherent to asking about a shared account, not something
  this endpoint could arrange away.

#### Extractor template for tools like CCSwitch

CCSwitch describes "where to ask and how to read the answer" as a small template.
Three things differ from the DeepSeek one, and copying it verbatim reads nothing:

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

- **`isValid` means "was a balance read", not "is there money left".** An exhausted
  pool is still a valid read whose `remaining` is 0; reporting it as invalid sends
  people to check their key when the fix is a top-up. The DeepSeek template's
  `is_available || true` is always true, so it never reports anything — it is not a
  check.
- **`remaining` is an integer count of 0.001-credit units.** The template above
  divides by `scale` and returns a figure a person can read; if the tool compares or
  accumulates it and wants the raw integer, drop the division — but whichever you pick
  has to agree with `unit`.
- **Do not put `/v1` in `baseUrl`.** The convention is base = host root, version
  carried by the path; if the tool's `baseUrl` is already `…/v1`, change this to
  `{{baseUrl}}/credits`, or it becomes `/v1/v1/credits`.

---

### 1.2 `POST /v1/responses`

**Purpose**: OpenAI Responses API compatible endpoint.

**Request headers**:
```
Authorization: Bearer sk-relay-xxxxxxxxxxxxxxxxxxxxxxxxxxxx
Content-Type: application/json
```

**Request body** (OpenAI standard):
```json
{
  "model": "gpt-4o-mini",
  "input": "Hello, how are you?",
  "stream": false
}
```

Or use the array form:
```json
{
  "model": "gpt-4o-mini",
  "input": [
    {"type": "input_text", "content": "Hello"}
  ],
  "stream": false
}
```

**Response**:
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

**Upstream behaviour and protocol conversion**:
the `openai-responses` row of the route table says what happens:

- **Not served** → this provider does not answer this endpoint.
- **Passed through** → forwarded as-is to `<baseUrl>/responses` (the vendor
  publishes Responses itself).
- **Routed to `responses`** → the request is rewritten into the Responses shape and
  sent to `<baseUrl>/responses`, and the answer is converted back into the Responses
  structure above.
- **Routed to `chat`** → converted to a Chat request body and sent to
  `<baseUrl>/chat/completions`, then the Chat response is converted back into the
  Responses structure above.
- **Routed to `anthropic`** → converted to an Anthropic Messages request and sent to
  `<baseUrl>/v1/messages` (or the row's own Anthropic base URL), then converted back
  into the Responses structure.
- **Routed to `gemini`** → converted to a Gemini request and sent to
  `<baseUrl>/models/<model>:generateContent` (the key travels in `x-goog-api-key`),
  then the `candidates` are converted back into the Responses structure.

**Usage field compatibility**: different upstreams name their usage fields differently.
Chat Completions uses `prompt_tokens` / `completion_tokens`; Responses and Anthropic use
`input_tokens` / `output_tokens`. The relay understands both and records them
internally as `promptTokens` / `completionTokens`.

**Streaming**: when the client sends `stream: true`, the gateway asks the upstream for a
stream and translates its frames into the shape the client asked for (Responses, Chat
Completions and Gemini each have their own frame shapes — see
`src/lib/protocol/stream-frames.ts`), so the text arrives piece by piece. A conversion
does not turn a stream into one whole answer.

---

### 1.3 `GET /v1/models`

**Purpose**: returns the list of models this API key can reach.

**What is in the list** = the models exposed by the admin's enabled providers
**∩ the account's whitelist ∩ the key's whitelist** (see
[architecture §6.3](architecture.md)). In other words: **every model in the list
can be called**; a model that is not in it is refused with
`403 model_not_allowed`. `GET /anthropic/v1/models` is the same rule, minus the
media models.

**Response**:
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

Beyond OpenAI's standard fields, chat entries carry the parameters declared in the model configuration: `context_length`, `max_output_tokens`, `reasoning_levels`, plus the OpenRouter / AMD Token Factory-style `top_provider.context_length` and `top_provider.max_completion_tokens` (`name` and `description` come from model notes). These are extension fields; OpenAI SDKs ignore unknown keys and RelayAB itself reads them back when it probes an upstream's model list.

---

### 1.4 `POST /anthropic/v1/messages`

**Purpose**: Anthropic Messages compatible endpoint.

**Request headers** (both authentication methods are supported):
```
x-api-key: sk-relay-xxx            # used by the Anthropic SDK / Claude Code
# or
Authorization: Bearer sk-relay-xxx # OpenAI-style clients

anthropic-version: 2023-06-01
Content-Type: application/json
```

**Request body** (Anthropic standard):
```json
{
  "model": "claude-3-5-sonnet-20241022",
  "max_tokens": 1024,
  "messages": [{"role": "user", "content": "Hi"}]
}
```

**Response**: the standard Anthropic Messages response format.

**Provider selection**: the candidates are the providers whose route table answers
the `anthropic-messages` surface, and the first one by ascending `priority` is
taken. That surface says one of three things:

- **Not served** → this provider does not answer this endpoint.
- **Passed through** → the request goes out as it arrived to the vendor's own
  `/v1/messages` (at the row's Anthropic base URL; leave it empty and it is derived
  from `baseUrl` with one trailing `/v1` stripped).
- **Routed to X** → the gateway rewrites the request into X's shape, sends it to X's
  endpoint, and rewrites the answer back into the Anthropic structure.

> Note that the Anthropic base URL and `baseUrl` are two different things. For
> example, MiniMax's OpenAI base URL is `https://api.minimaxi.com/v1` while its
> Anthropic base URL is `https://api.minimaxi.com/anthropic` — the two cannot be
> mixed, and only an Anthropic surface that is **passed through** uses the latter.
> See [architecture.md §7.5](architecture.md#75-adding-an-anthropic-provider) for the
> configuration steps.

---

### 1.5 `GET /healthz`

**Purpose**: health check, no authentication required.

**Response**:
```json
{ "ok": true, "data": { "status": "ok", "version": "0.1.0" } }
```

---

### 1.6 The other model-call endpoints

The model calls that are not conversations. They share one key, one error
envelope and the same balance headers, and they wear OpenAI's own shapes — so a
client does not need a second parser for them.

| Endpoint | Purpose | Upstream | Billed on |
| --- | --- | --- | --- |
| `POST /v1/embeddings` | Embedding a text | `<baseUrl>/embeddings` | Input tokens only (there is no output) |
| `POST /v1/rerank` | Re-ranking (Cohere's and Jina's dialects) | `<baseUrl>/rerank` | Input tokens plus the output tokens the upstream reports |
| `POST /v1/moderations` | Content moderation | `<baseUrl>/moderations` | Input tokens (the upstream reports no usage, so they are estimated) |
| `POST /v1/audio/translations` | Speech translation (multipart) | The media spec's path | Per item |

**No upstream, no endpoint**: the Anthropic Messages protocol has no
`/embeddings`, `/rerank` or `/moderations`, so an Anthropic-format provider is
not a candidate for those three — there is nothing there to translate.

### 1.7 The Gemini client surface

| Endpoint | Purpose |
| --- | --- |
| `POST /v1beta/models/{model}:generateContent` | A Gemini conversation (the body is `contents`) |
| `POST /v1beta/models/{model}:streamGenerateContent` | A Gemini streamed conversation |
| `GET /v1beta/models` | The Gemini model list (a `models` array, each named `models/<model>`) |

Auth uses Google's carriers (`x-goog-api-key` or `?key=`); the OpenAI-shaped ones
work too. These paths are rewritten to `/api/v1beta/*` by `next.config.mjs` —
**the rewrite layer has to be committed along with the route** when a public
path changes.

This surface reads the `gemini-generate` row of the route table too:

- **Not served** → this provider does not answer this endpoint.
- **Passed through** → the Google vendor's own `generateContent` endpoint receives
  the client's body with not one field changed (this direct path was added later;
  a Gemini upstream used to be reached through the Responses pivot).
- **Routed to X** → the gateway rewrites the request into X's shape, sends it to X's
  endpoint, and rewrites the answer back into the Gemini shape.

> **A Google upstream differs in two ways**: the key travels in `x-goog-api-key`,
> raw, with no `Bearer` in front of it; every other vendor takes
> `Authorization: Bearer <key>`. Its model list is at `<baseUrl>/models` (Google's
> base URL already carries `/v1beta`), not at `/v1/models` — asking for
> `/v1/models` there is a 404 that reads as "this vendor has no model list".

### 1.8 The realtime surface (WebSocket)

| Endpoint | Purpose |
| --- | --- |
| `GET /v1/realtime?model={model}` | A realtime session (WebSocket upgrade) |

Realtime is **an event protocol over one long-lived connection**, not a
request/response call. The client sends events (`session.update` to change the
session's settings, `conversation.item.create` to put what the user said into the
conversation, `response.create` to ask for an answer) and the server sends
events back (`response.output_text.delta` as the text arrives, ending with
`response.done`, which carries the usage).

**This endpoint is taken over by the custom server** (`server.mjs`), not by a
Next.js route — a route handler cannot see the socket an upgrade arrived on (the
runtime owns it). So it deliberately has **no `/api/...` route file**: an
ordinary HTTP request gets `426 Upgrade Required`, with an `Upgrade: websocket`
header.

The pivot inside the gateway is the Responses shape: realtime events become a
Responses request, the upstream may answer in any dialect, and the answer comes
back as realtime events — so **a vendor that only speaks OpenAI-compatible
protocols is reachable by a realtime client too**. **Text only**: the audio
events (`input_audio_buffer.*`) and the audio modality get an explicit error
event rather than being dropped quietly.

Auth uses the customer key (`Authorization: Bearer sk-relay-…`; `x-api-key` is
accepted too). No model → `400 missing_model`; no provider maps that model →
`400 model_not_mapped`.

---

## 2. Admin API (session authentication)

> Every `/api/admin/*` route requires `session.userId` to be present and
> `session.role === "admin"`. Unauthorized requests get 401 / 403.

### 2.1 Authentication

#### `POST /api/auth/login`
**Request body**:
```json
{ "username": "alice", "password": "secret" }
```
**Response**:
```json
{ "ok": true, "data": { "user": { "id": "...", "username": "alice", "role": "user" } } }
```
Sets the `relay_session` cookie.

#### `POST /api/auth/logout`
Clears the cookie.

#### `GET /api/auth/me`
**Response**:
```json
{ "ok": true, "data": { "user": { "id": "...", "username": "alice", "role": "user" } } }
```

---

### 2.2 User Management

#### `GET /api/admin/users`
Query parameters: `?limit=50&cursor=xxx`

> **There is no `q` search parameter.** The route's own JSDoc header still advertises
> `?q=`, but the handler only reads `limit` and `cursor` — a `q` is silently ignored.
> Filtering is done client-side in the admin panel.

**Response**:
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
**Request body**:
```json
{ "username": "bob", "password": "optional-supplied-value", "role": "user", "displayName": "Bob" }
```

> ⚠️ **Omit `password` entirely — do not send the string `"generate"`.**
> Auto-generation triggers only when the field is **absent** (`password === undefined`).
> Any string you do send is used **verbatim as the password**, so sending
> `"generate"` would set every such user's password to the literal word `generate`.

When `password` is omitted, a random password is generated and returned once:

**Response**:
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
Body: `{ displayName?, role?, quotaType?, quotaLimit?, quotaUsed?, maxActiveKeys?, allowedModels? }`

> **There is no `disabled` field on a user.** Disabling a user does not exist; the
> admin panel offers Reset Password / Edit Display Name / Delete only. What you can
> do instead is set `quotaLimit: 0` to cut a user off, or delete them.

#### `POST /api/admin/users/[id]/reset-password`
Generates a new random password and returns it once.

#### `DELETE /api/admin/users/[id]`
Cascading delete of every key and log belonging to that user.

---

### 2.3 Key Management

#### `GET /api/admin/keys?userId=xxx`
Query parameters: `?userId=` (optional, omit to skip filtering) and `enabledOnly=true`
(returns only enabled keys).

> The parameters are `userId` and `enabledOnly` — **not** `enabled` and **not**
> `expired`. Neither of those is read, so passing them silently returns every key.

**Response**:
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

> **Key state**:
> - `enabled: true` — active
> - `enabled: false` — disabled (the user can re-enable it themselves)
> - `forceDisabled: true` — force-disabled (an admin action; the user cannot re-enable it)

#### `POST /api/admin/keys`
**Request body**:
```json
{
  "userId": "01J...",
  "label": "Macbook"
}
```

> A key is enabled by default after creation. The key's quota (credits / token allowance)
> is allocated by the admin to the user; the key itself stores no quota information.

**Response**:
```json
{
  "ok": true,
  "data": {
    "key": { /* the same object as in GET */ },
    "plainKey": "sk-relay-XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
  }
}
```

#### `PATCH /api/admin/keys/[id]`
Updates `label` / `expiresAt` / `allowedModels` / `enabled`.

#### `POST /api/admin/keys/[id]/toggle`
```json
{ "enabled": true }
```
Or to force-disable:
```json
{ "enabled": false, "forceDisabled": true }
```

#### `DELETE /api/admin/keys/[id]`

---

### 2.4 Provider Management

#### `GET /api/admin/providers`
#### `POST /api/admin/providers`
```json
{
  "name": "OpenAI primary",
  "kind": "openai",
  "baseUrl": null,
  "apiKey": "sk-...",
  "modelMapping": {"gpt-4o-mini": "gpt-4o-mini-2024-07-18"},
  "enabled": true,
  "priority": 1
}
```
**Response**: `{ "ok": true, "data": { "provider": { … } } }` — the provider object
**without** the apiKey in plaintext. (`GET /api/admin/providers` returns
`data.providers`, an array, in the same envelope.)

#### `PATCH /api/admin/providers/[id]`
#### `DELETE /api/admin/providers/[id]`

---

### 2.5 Usage Statistics

#### `GET /api/admin/usage`
Query parameters:
- `range=today|7d|30d|90d|all|custom` (default `all`)
- `from` / `to`: local dates `YYYY-MM-DD` for `range=custom` (both ends inclusive)
- `userId`: restrict to a single account
- `tzOffset`: timezone offset in minutes, default `480` (GMT+8)

Admins can view site-wide usage; the totals for `range=all` come from each key's
cumulative counters, so they stay accurate even when an individual key's logs are
truncated (cap of 1000 entries).

**Response**:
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

> `totals` / `breakdown` are v1 compatibility fields; the admin panel's **Usage** page uses
> `summary` / `series` / `by*`.
> Range figures come from `usage_buckets`: older hours are **merged** into UTC-day rows (every
> counter is summed first, then only the hours just folded in are removed), so every range is
> complete at whatever resolution it has aged into and never understates usage.
> When a range asks for hour grain but the window already holds day rows, the response's
> `range.grain` drops to `day`; `bucket` in `series` is then `YYYY-MM-DD`, otherwise
> `YYYY-MM-DDTHH`.
>
> Performance: the range breakdown reads `usage_buckets` (the pre-aggregation table) only, and
> the computed result is retained in the Next data cache for roughly 30 seconds, so quickly
> switching ranges or refreshing hits the cache. In other words, the data this endpoint
> returns can lag by up to about 30 seconds.

#### `GET /api/user/usage`
Same parameters (`range` / `from` / `to` / `tzOffset`), scoped to all keys of the currently
logged-in account. The response fields are `range` / `summary` / `series` / `byKey` /
`byModel` / `byProvider` / `webSearch` (no `byUser`).

Matching UI: the usage section of `/dashboard` for users, `/admin/usage` for admins (with
drill-down by `userId`).

### 2.6 Media Endpoints (image / video / speech / music)

OpenAI-shaped media endpoints, driven by a **declarative adapter protocol** (see
[模型适配协议/README.md)](../模型适配协议/README.md)). Authentication is the same as for
`/v1/*` (Bearer `sk-relay-…`).

> **Note:** the media adapter protocol is maintained in Chinese only —
> [`docs/模型适配协议/README.md`)](../模型适配协议/README.md).

| Endpoint | Body | Notes |
| --- | --- | --- |
| `POST /v1/images/generations` | JSON `{model,prompt,n,size,response_format,seed?}` | Text-to-image, returns `{created,data:[{url}|{b64_json}]}` |
| `POST /v1/images/edits` | multipart `image[,image…],prompt,model[,n,size]` (repeat `image` for 1–16 references; `image[]` also accepted) | Image-to-image; every upload becomes a data URL, with `$.image` the first and `$.images` all of them |
| `POST /v1/videos/generations` | JSON `{model,prompt[,n,size]}` | Async upstreams are submitted to and polled inside the engine; the client only receives one response |
| `POST /v1/audio/music` | JSON `{model,prompt[,n]}` | Music generation |
| `POST /v1/audio/speech` | JSON `{model,input,voice?,speed?}` | TTS, **returns the audio bytes verbatim** (the ≤25MB input limit applies to transcriptions) |
| `POST /v1/audio/transcriptions` | multipart `file,model[,language,prompt]` | STT, returns `{text,id?}` |
| `POST /v1/media/jobs` | JSON `{capability,model,prompt,…}`, `capability` ∈ `image.generate`/`image.edit`/`video.generate`/`music.generate` | **Async job**: answers `202` + the job immediately and holds no connection; for `image.edit` put references in `images` (data URL or public URL, 1–16) |
| `GET /v1/media/jobs/{id}` | — | Poll: `status` ∈ `queued`/`running`/`succeeded`/`failed`; on success `result` has the same shape as the synchronous route (`{created,data:[…]}`) |
| `DELETE /v1/media/jobs/{id}` | — | Cancel: a queued job fails at once, a running one aborts upstream, `error.code = job_cancelled` |
| `ANY /v1/raw/[provider]/[...path]` | the vendor own body / query (plus `?model=`) | **Verbatim passthrough**: method, path, query, body and response are forwarded untouched, with only that provider key injected. `?model=` is required (whitelist + billing); a submit (non-GET) 2xx is billed once, polls are not |
> Whether `/v1/raw` is open depends on the provider **mode**: `spec` keeps it closed (use the spec routes); `passthrough` opens it, and its optional path allowlist narrows it to those prefixes (`/v1/videos` allows `/v1/videos/up_1` but not `/v1/videos-admin`). An empty allowlist means any path. Rows written under the old values keep their meaning with no migration: `advanced`/`simple` read as `spec`, `restricted` as `passthrough`.

> **After a restart**: a job that already reached the vendor (specs with `async.poll`) is **resumed** — the upstream task keeps running whether or not this process does. Jobs that never reached the vendor, and synchronous vendors (no upstream task to resume), are marked `failed` / `job_interrupted` and must be submitted again.
| `GET /v1/audio/voices` | none | Lists the voices this deployment can speak with (see §2.6.1) |

#### `GET /v1/audio/voices`

**This is a RelayAB addition, not an OpenAI endpoint.** OpenAI has no voice-listing call at all:
its voices are a type union inside the `voice` parameter, so there is nothing to fetch. What is
borrowed is only the **envelope**, `{object: "list", data: [...]}`, so a client already parsing
list responses does not need a second parser. Nothing about the shape is a compatibility claim.

Response:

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

Each entry in `data[]`:

| Field | Meaning |
| --- | --- |
| `id` | The value to send as `voice` |
| `name` / `description` | The vendor's label and description, or `null` — never invented |
| `models` | Client **model names** this voice works with. `null` = **not narrowed**, so it applies to every model the spec serves — which is different from "unknown" |
| `source` | `vendor` (returned by the vendor's listing) or `declared` (written by the operator in the spec) |
| `narrowedBy` | Who supplied `models`: `vendor`, `declared`, or `null` (nobody) |
| `provider` | Which spec the entry came from: `provider id:client model names`, falling back to the display name. Two specs of one provider never merge silently |

Both sources are **first-class**, not primary-and-fallback: MiniMax has `POST /v1/get_voice`
(three buckets — `system_voice` / `voice_cloning` / `voice_generation` — and the answer is the
account's real library, so a cloned voice only appears after its first use), while OpenAI has no
listing endpoint at all and can only be declared. When both name the same id the vendor wins,
including its `models` narrowing.

`unavailable[]` lists the providers that could **not** be read, with the reason. It exists because
a failure reported as nothing would read as `data: []`, which a client takes to mean "this account
has no voices" and caches. A failure is never cached, so the next call retries and a recovered
vendor is picked up immediately.

The rest of the rules:

- **It is not charged.** Nothing is produced, so nothing settles; the `x-ratelimit-*` headers are
  the same as on every other `/v1/*` response. The only outbound calls are the vendors' own voice
  listings (reads), and **each provider's result is cached for 5 minutes** in process, with expiry
  measured against the server clock.
- **The pool is not checked.** Same reasoning as `/v1/credits`: a read cannot spend, so an empty
  pool is not a reason to refuse — and "what can I speak with" is asked precisely when the balance
  is nearly gone.
- Authentication is the same as for the other media endpoints (Bearer `sk-relay-…`).

Admin endpoints (admin only):

| Endpoint | Notes |
| --- | --- |
| `GET/POST /api/admin/media-providers` | List / create media providers (including the spec, validated on save) |
| `GET/PATCH/DELETE /api/admin/media-providers/[id]` | View / update (including replacing the spec) / delete |

Billing: `models[client model name].pricePerItem × successful item count` (`pricePerItem`
is **how many whole credits each item costs**, stored internally in units of 0.001
credits). Failures and content-safety rejections are not billed; media always deducts
credits. Usage rows record `images` and `capability`.

Model discovery: media models only appear in `GET /v1/models` (with `relay` metadata),
and **never** appear in `GET /anthropic/v1/models`.

### 2.7 Route aliases

`next.config.ts` rewrites the public surface onto the internal `/api` tree, so
each of these is reachable under **two** paths:

| Public path | Internal path |
| --- | --- |
| `/v1/*` | `/api/v1/*` |
| `/anthropic/*` | `/api/anthropic/*` |

Everything under `/api/admin/*`, `/api/user/*` and `/api/auth/*` is reachable only
at its `/api/...` path.

### 2.8 Additional routes not covered above

| Route | Purpose |
| --- | --- |
| `GET /api/config` | Public runtime configuration for the welcome page and docs page |
| `POST /api/auth/change-password` | Self-service password change (current + new twice) |
| `GET /api/admin/settings` | Instance-wide settings |
| `POST /api/admin/providers/probe` | Probe an upstream endpoint before saving a provider |
| `GET /api/admin/providers/[id]/models` | Fetch the model list an upstream offers |
| `POST /api/admin/providers/[id]/test` | Test connectivity to a saved provider |
| `GET /api/admin/users/[id]/delete-form` | Confirmation form before deleting a user |
| `GET /api/user/keys` · `GET/PATCH/DELETE /api/user/keys/[id]` | The user's own key management |
| `GET /api/user/profile` | The signed-in user's own profile |
| `POST/GET /v1/search` | Paid web search (Bearer `sk-relay-…`); billed at a fixed price per call. The `service` field names which of the deployment's search services to use; with no name, the service the operator marked as the default answers. `count` is another name for `limit`, and `need_content: true` asks the search service for the page bodies. **A search that found nothing is not charged** |
| `POST /v1/tools/search` | The other name for `/v1/search`: the same endpoint, the same price |
| `POST /v1/fetch` | Fetch one page and get it back as Markdown (Bearer auth, **not charged**); `/v1/tools/fetch` is the same endpoint |
| `GET /v1/search/services` | The catalogue of the deployment's search services (the same idea as `GET /v1/models`); `id` is the name a search request's `service` field takes |
| `GET/PUT /api/admin/search` | Read / save the **environment fallback price** and the **default search service** (the feature-wide switch was folded into each provider row's `enabled`) |
| `GET/POST /api/admin/search-providers` | List / create search backends (SearXNG, Tavily, Brave), each with its own per-call price and **client-visible name** |
| `GET/PATCH/DELETE /api/admin/search-providers/[id]` | View / update / delete one backend; a blank `apiKey` keeps the stored key. **A default service is marked here**, and the default row carries the "default" badge in the panel |
| `POST /api/admin/search-providers/[id]/test` | Run one query through that backend; **billed as usual** (the panel's test button goes through the same settlement), and it works while the backend is disabled |

---

## 3. Middleware Behaviour

### 3.1 `middleware.ts`

> **The middleware does not authenticate anything.** An earlier version of this
> document claimed it checked the session cookie and redirected to `/login`; it
> never has. Every admin route does its own session check inside the handler
> (`requireAdmin` / `requireUser` in `src/lib/auth/session.ts`) and answers
> `403 forbidden` — not a 302 — when the session is missing. The middleware only
> handles cross-cutting request concerns:

1. **Path normalisation** — collapses a duplicated `/v1/` prefix, which is what
   OnlyOffice's OpenAI template produces when a base URL already ends in `/v1`
   (`/v1/v1/models` → `/v1/models`).
2. **CORS** — answers preflight `OPTIONS` requests and stamps CORS headers on the
   public `/v1/*` and `/anthropic/*` surface, so browser-hosted clients can read
   responses.
3. **`Cache-Control: no-store`** on `/api/auth*`, `/api/admin*` and `/api/user*`
   responses, as defence in depth (the handlers read cookies too).
4. **Usage-view cookie** — remembers the last-used range/scope/metric on the usage
   screens and replays it when the URL carries no view parameters.
5. **Unknown `/docs` slugs** — redirected to the docs index.

Public and static assets return early.

### 3.2 Error Handling
Any uncaught exception → 500 `{ ok: false, error: { code: "internal_error" } }`.

> This applies to the **session surface** only. An uncaught exception on `/v1/*` is
> also a 500, but the body is
> `{ "error": { "message", "type": "server_error", "code": "internal_error" } }`.

---

## 4. Client Configuration Examples

### OpenAI SDK Configuration
```javascript
import OpenAI from 'openai';

const client = new OpenAI({
  apiKey: 'sk-relay-xxxxxxxxxxxxxxxxxxxxxxxxxxxx',
  baseURL: 'https://your-domain.com/v1'
});
```

### Anthropic SDK Configuration
```javascript
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic({
  apiKey: 'sk-relay-xxxxxxxxxxxxxxxxxxxxxxxxxxxx',
  // The SDK requests `${baseURL}/v1/messages`, so this only goes up to /anthropic
  baseURL: 'https://your-domain.com/anthropic'
});
```

### Where Model Names Come From

The model names a client can use are the **left-hand column** of the `modelMapping`
configured by the admin on a provider. `GET /v1/models` shows the full list — just copy
from it.

These names are only aliases and do not indicate the upstream vendor. Prefer the real
upstream model name (for example `minimax-M3`) over writing something like
`claude-sonnet-4-6` just to get a particular client running — these names are exposed to
all users and end up in usage logs. If the client lets you pick the model (such as Claude
Code's `ANTHROPIC_MODEL`), change the client instead.

### Responses API Configuration (Codex, etc.)

```toml
model_provider = "custom"
model = "minimax-M3"
wire_api = "responses"

[model_providers.custom]
name = "custom"
wire_api = "responses"
base_url = "https://your-domain.com/v1"
experimental_bearer_token = "sk-relay-xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
```
