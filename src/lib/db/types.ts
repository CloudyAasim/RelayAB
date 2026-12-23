/**
 * src/lib/db/types.ts
 *
 * Domain types shared between the persistence layer (Redis) and the
 * business logic layer. These mirror the shapes described in
 * docs/data-model.md.
 *
 * Convention: all `id` fields are ULID strings (26 chars, sortable).
 * All timestamps are ISO 8601 strings (UTC) for portability.
 */
import { z } from "zod";
import { sanitizeLevelList } from "@/lib/providers/reasoning-levels";

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** ULID: 26-character base32 string. We don't enforce the format strictly
 * because validation is done at the repository layer. */
export type Ulid = string;

export type IsoDateString = string;

export const RoleSchema = z.enum(["admin", "user"]);
export type Role = z.infer<typeof RoleSchema>;

export const QuotaTypeSchema = z.enum(["credits", "tokens"]);
export type QuotaType = z.infer<typeof QuotaTypeSchema>;

/**
 * Per-user display timezone, represented by one city per UTC offset.
 *
 * The offsets are fixed (no DST), matching the report's fixed-offset bucketing;
 * `utc` is displayed as London, the representative city for Coordinated
 * Universal Time. Optional on the record so accounts created before this
 * setting existed keep parsing; readers fall back to `DEFAULT_TIMEZONE`.
 */
export const TimezoneSchema = z.enum([
  "pago-pago",
  "honolulu",
  "anchorage",
  "san-francisco",
  "denver",
  "mexico-city",
  "new-york",
  "santiago",
  "sao-paulo",
  "praia",
  "utc",
  "paris",
  "cairo",
  "istanbul",
  "tehran",
  "dubai",
  "kabul",
  "karachi",
  "new-delhi",
  "kathmandu",
  "dhaka",
  "yangon",
  "jakarta",
  "shanghai",
  "tokyo",
  "adelaide",
  "sydney",
  "noumea",
  "auckland",
  "apia",
  "kiritimati",
]);
export type Timezone = z.infer<typeof TimezoneSchema>;
export const DEFAULT_TIMEZONE: Timezone = "shanghai";

/**
 * The vendor's own category.
 *
 * `openai` and `anthropic` are the two named upstreams, `custom-openai` is an
 * OpenAI-compatible one under another name, and `azure` is Microsoft's. **`gemini`
 * is Google's own API** — `generateContent`, not a Chat Completions clone, so
 * calling it `custom-openai` would have been the one thing in the row that
 * was plainly untrue.
 *
 * What the vendor speaks is decided by the route table; this says who it is.
 */
export const ProviderKindSchema = z.enum([
  "openai",
  "anthropic",
  "custom-openai",
  "azure",
  "gemini",
]);
export type ProviderKind = z.infer<typeof ProviderKindSchema>;

/**
 * The protocols a vendor's own API speaks.
 *
 * `responses` and `chat` are served natively by the OpenAI surfaces. The other
 * two are not OpenAI-side protocols at all: they are the statement that **the
 * OpenAI surfaces are served by translating**. A vendor that only publishes an
 * Anthropic Messages endpoint — or Google's own Gemini endpoint — can still be
 * called by an OpenAI client, because the gateway rewrites the request into
 * that vendor's shape and the answer back.
 *
 * The Anthropic one used to be impossible: Anthropic-format rows were excluded
 * from the OpenAI surfaces entirely, so a Claude model was invisible to an
 * OpenAI SDK, a Responses client and a Gemini client. The conversion code was
 * written and never called.
 */
export const UpstreamFormatSchema = z.enum(["responses", "chat", "anthropic", "gemini"]);
export type UpstreamFormat = z.infer<typeof UpstreamFormatSchema>;

/**
 * The protocols the OpenAI-facing side of a provider can be.
 *
 * The same set as the upstream's own, and deliberately so: the face's format
 * says which dialect the gateway speaks to the vendor in, and that is exactly
 * what the upstream's format says. `"responses"` and `"chat"` are served
 * natively; `"anthropic"` and `"gemini"` are served by translating.
 */
export const OpenAIFaceFormatSchema = UpstreamFormatSchema;
export type OpenAIFaceFormat = UpstreamFormat;

// ---------------------------------------------------------------------------
// User
// ---------------------------------------------------------------------------

/**
 * Default policy for a freshly created user.
 *
 * QUOTA LIVES ON THE USER, NOT THE KEY.
 *
 * This is the central modelling decision of the whole gateway, so it is
 * worth spelling out. A user is granted a pool of credits (or tokens) by an
 * admin. Every API key that user creates draws from that single pool:
 *
 *     admin grants Alice 1000 积分
 *       Alice creates key A, key B, key C
 *       calls on A, B and C all decrement the same 1000
 *
 * The alternative — a quota per key — silently multiplies whatever the
 * admin granted by the number of keys a user mints, which is not what
 * "give Alice 1000 credits" means to anyone.
 *
 * Fields:
 *  - `quotaType`      unit of the pool: "credits" (积分) or "tokens".
 *  - `quotaLimit`     size of the pool, in `CREDIT_SCALE` integer units for
 *                     credits. `0` means "not yet granted" → all calls are
 *                     rejected until an admin allocates something.
 *  - `quotaUsed`      consumed so far, same unit as `quotaLimit`.
 *  - `maxActiveKeys`  cap on simultaneously enabled keys. `0` = no cap.
 *  - `allowedModels`  models this user may call. `null` = every model exposed
 *                     by the configured providers; `[]` = none of them.
 *  - `allowedSearchProviders`  the deployment's search services this user may
 *                     use, by their client-visible `serviceId`. `null` = every
 *                     enabled one; `[]` = none. A service's price is its own,
 *                     so this is also the list of vendors the account can be
 *                     charged by.
 *  - `allowedPlans`   the subscription plans this user may reach through
 *                     a plan key, by plan id. `[]` = no plan may be keyed.
 *                     A plan is a vendor account somebody else already
 *                     pays for, so this list is a permission, not a price.
 *
 * ## `null` and `[]` are different answers
 *
 * Every scope field distinguishes "unrestricted" from "nothing": `null` is
 * "no restriction was set", and `[]` is a restriction that happens to allow
 * nothing. Reading `[]` as "all" — which this codebase used to do — makes an
 * empty selection silently grant everything, so a group created with no
 * boxes ticked reached the whole catalogue. The "everything" choice is now
 * carried by `null` explicitly, which only a deliberate toggle produces.
 */
export const DEFAULT_USER_ALLOCATION = Object.freeze({
  quotaType: "credits" as QuotaType,
  quotaLimit: 0,     // nothing granted yet — admin must allocate
  maxActiveKeys: 0,  // 0 = no cap
  // Unrestricted by default; see the `null` vs `[]` note above.
  allowedModels: null as string[] | null,
  allowedSearchProviders: null as string[] | null,
  allowedPlans: [] as string[],
});

/**
 * A named access-scope template.
 *
 * ## Scope only — never quota
 *
 * A group answers "which models, search services and plans may these accounts
 * reach", and nothing else. Quota and the active-key cap describe what an
 * account *has*; they are set per account and must survive any group edit, so
 * the template deliberately does not carry them.
 *
 * ## Why a template and not an inheritance
 *
 * The group's values are **copied** onto every member when the group is
 * assigned, and copied again when the group is edited. The user row stays the
 * single source of truth for every enforcement point, so an execution path can
 * never disagree with what the screens advertise.
 *
 * A live lookup would have been smaller, but it puts a join in front of the
 * hottest read in the app and lets a member's access change underneath a
 * request already in flight.
 */
export const UserGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(64),
  description: z.string().nullable().default(null),
  // ----- Access scope, same shape as a user's (see above) -----
  // `.default(null)` fires only for a missing field, never for an explicit
  // `null` — so "unrestricted" round-trips instead of collapsing to `[]`.
  allowedModels: z.array(z.string()).nullable().default(null),
  allowedSearchProviders: z.array(z.string()).nullable().default(null),
  allowedPlans: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type UserGroup = z.infer<typeof UserGroupSchema>;

/** The access-scope fields a group carries — what assignment copies onto a user. */
export type AllocationPolicy = Pick<
  UserGroup,
  "allowedModels" | "allowedSearchProviders" | "allowedPlans"
>;

export const UserSchema = z.object({
  id: z.string().min(1),
  username: z.string().min(3).max(32),
  passwordHash: z.string().min(1), // bcrypt hash, e.g. $2a$12$...
  role: RoleSchema,
  displayName: z.string().min(1).max(64),
  /** Display preference (see TimezoneSchema). Absent = DEFAULT_TIMEZONE. */
  timezone: TimezoneSchema.optional(),
  /**
   * Preferred Realtime model (self-service). Null/absent follows the
   * deployment's default configured by an administrator. Only models the
   * account may call can be selected.
   */
  realtimeModel: z.string().max(200).nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastLoginAt: z.string().nullable(),
  // ----- Admin-controlled policy (see DEFAULT_USER_ALLOCATION above) -----
  quotaType: QuotaTypeSchema.default(DEFAULT_USER_ALLOCATION.quotaType),
  quotaLimit: z
    .number()
    .int()
    .nonnegative()
    .default(DEFAULT_USER_ALLOCATION.quotaLimit),
  quotaUsed: z.number().int().nonnegative().default(0),
  maxActiveKeys: z
    .number()
    .int()
    .nonnegative()
    .default(DEFAULT_USER_ALLOCATION.maxActiveKeys),
  allowedModels: z
    .array(z.string())
    .nullable()
    .default(null),
  allowedSearchProviders: z
    .array(z.string())
    .nullable()
    .default(null),
  allowedPlans: z
    .array(z.string())
    .default([]),
  /**
   * The group whose policy this account mirrors, or null for a hand-managed
   * account.
   *
   * While set, the allocation fields above are a copy of the group's and an
   * edit to the user must not change them — see `lib/db/groups.ts` for the
   * propagation that keeps the copy current.
   */
  groupId: z.string().nullable().default(null),
});
export type User = z.infer<typeof UserSchema>;

/**
 * Safe view of a user (omit passwordHash). Used in API responses and
 * UI rendering.
 */
export type PublicUser = Omit<User, "passwordHash">;

// ---------------------------------------------------------------------------
// ApiKey
// ---------------------------------------------------------------------------

export const ApiKeySchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  label: z.string().min(1).max(64),
  expiresAt: z.string().nullable(),
  /**
   * Admin-forced disable. When true, the key cannot be enabled by the user.
   */
  forceDisabled: z.boolean().default(false),
  enabled: z.boolean(),
  /**
   * Optional per-key narrowing of the user's model whitelist.
   *
   * The effective permission is the INTERSECTION of the user's whitelist and
   * this key's whitelist. That lets a user mint e.g. a "read-only cheap
   * models" key without asking an admin to re-scope their whole account.
   * `[]` means "no additional restriction" — the user's whitelist still
   * applies.
   */
  allowedModels: z.array(z.string()),
  /**
   * The subscription plan this key is bound to, or `null` for an ordinary
   * relay key.
   *
   * The two are different credentials rather than one with extra rights: a
   * plan key names the upstream account its traffic is forwarded to, and its
   * requests never touch the relay balance. The binding lives on the key
   * because that is what the client presents — the address it is given is the
   * ordinary `/v1`, and the secret alone decides which vendor answers.
   */
  planId: z.string().min(1).nullable().default(null),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
});
export type ApiKey = z.infer<typeof ApiKeySchema>;

/**
 * View of an API key safe to return to a client.
 *
 * `ApiKey` carries no secret material at all: the hash never leaves the query
 * that looked the key up, and the plaintext is returned once, at creation. So
 * the whole row can cross the RSC boundary — and must, since these rows are
 * handed to `"use client"` components, whose props are serialised into the
 * flight payload embedded in the HTML. Any field added here is therefore
 * public: keep secrets out of the type rather than masking them at render.
 */
export type PublicApiKey = ApiKey;

// Note: ApiKeyWithPlaintext is defined in ./keys.ts to avoid circular deps.

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// ModelConfig
// ---------------------------------------------------------------------------

/**
 * What a model row is for.
 *
 * The gateway serves several kinds of model call off the same key: a
 * conversation, an embedding, a re-rank, a moderation. They are all rows of
 * the same table, and a list of names alone cannot tell a vector model from a
 * chat model — which matters exactly where the choice is made: the
 * administrator's model whitelist for an account.
 *
 * It is declared rather than guessed from the name. A vendor that calls its
 * embedding model `text-embedding-3-large` and one that calls it `bge-m3`
 * are the same kind of model, and no pattern of names gets that right for
 * every vendor.
 */
export const MODEL_PURPOSES = ["chat", "embedding", "rerank", "moderation"] as const;
export const ModelPurposeSchema = z.enum(MODEL_PURPOSES);
export type ModelPurpose = z.infer<typeof ModelPurposeSchema>;

/**
 * Model configuration including context length, output length, and credit cost.
 */
export const ModelConfigSchema = z.object({
  /** Upstream model ID */
  upstreamId: z.string(),
  /** Client-facing model ID (alias) */
  clientId: z.string(),
  /** Display name */
  displayName: z.string().optional(),
  /**
   * What this model is for.
   *
   * "chat" is the default because that is what a row written before this field
   * existed is: a model that answers. It is a claim about the past, not about
   * every model — a vector or a re-rank model has to say so, or it will be
   * filed under the conversation models and read as one.
   */
  purpose: ModelPurposeSchema.default("chat"),
  /** Context window size (input tokens) */
  contextLength: z.number().int().positive().default(128000),
  /** Maximum output tokens */
  maxOutputTokens: z.number().int().positive().default(8192),
  /**
   * The thinking levels this model takes, as the vendor spells them.
   *
   * An empty list is the honest answer for most models: a vendor publishes
   * levels only for models that think, and one that does not think has none to
   * publish. It is stored rather than defaulted to a set of four, because a
   * default is a list that is wrong for most of the models here — and wrong
   * silently, as a value the vendor ignores.
   */
  reasoningLevels: z.array(z.string().min(1).max(64)).max(24).default([]),
  /**
   * Whether this model acts on `reasoning_effort` at all.
   *
   * **The empty list above cannot answer this question, and the difference
   * matters.** An empty list means either "nobody has written the levels down
   * yet" or "this model has no levels, the vendor ignores the parameter" —
   * MiniMax-M3 is the second, and its documentation says so in as many words.
   * Offering a dropdown for the second case produces a control that looks right,
   * accepts a choice, and does nothing, which is the worst of the three
   * outcomes: worse than a refusal, because nothing reports the failure.
   *
   * So it is declared rather than inferred. Turning it off is a claim, and a
   * claim is somebody's to make — so nothing here invents one.
   *
   * This was `.default(true)`, so that a row written before the field existed
   * kept a working dropdown instead of being disabled by an upgrade. Every
   * reader of this field already tests `!== false`, which treats an absent field
   * exactly as `true`, so the default was never what protected the control — it
   * was only ever what *hid the difference* between "nobody has said" and
   * "somebody said yes". The docs catalogue needs that difference: it is the
   * whole reason a model that always reasons can be told apart from one that
   * takes a switch.
   */
  reasoningEffortSupported: z.boolean().optional(),
  /**
   * Whether this model acts on the thinking **switch** at all.
   *
   * The counterpart to the field above, and separate for the same reason: a
   * model can take depth levels and still refuse to be switched off, or take a
   * switch and have no levels. On this deployment both shapes exist — one model
   * answers a request to disable with an error, another accepts it and thinks
   * anyway, and only a third really obeys.
   *
   * A live control for any of the first two is a control that stores a choice,
   * sends it on every request, and changes nothing.
   *
   * Optional for the same reason as the field above, and it is not optional for
   * the same reason it is not `default(true)`: absent means nobody has declared
   * this model's thinking switch either way, and the catalogue says so rather
   * than guessing on the vendor's behalf.
   */
  thinkingSwitchSupported: z.boolean().optional(),
  /** Credit cost per 1M input tokens */
  inputCost: z.number().nonnegative().default(0),
  /** Credit cost per 1M output tokens */
  outputCost: z.number().nonnegative().default(0),
  /**
   * Credit cost per 1M input tokens the upstream served from its prompt cache.
   *
   * **Unset means "the same as `inputCost`**, which is the safe default and the
   * one a model configured before caching existed must keep: a miss on this
   * field has to cost the full input price, not nothing. Three states, not two,
   * because `0` is a real answer — "this vendor's cache reads are free" — and
   * collapsing it into "unset" would make a free cache unexpressible.
   */
  cachedInputCost: z.number().nonnegative().optional(),
  /**
   * Credit cost per 1M input tokens written *into* the upstream's cache.
   *
   * A separate field, not a multiple of the read price, because the vendors
   * disagree about whether writing is free (OpenAI) or a premium (Anthropic
   * charges 1.25× input). Unset falls back to `inputCost`, which is what a
   * vendor that does not distinguish them should be charged.
   */
  cacheWriteCost: z.number().nonnegative().optional(),
  /** Whether this model is enabled */
  enabled: z.boolean().default(true),
});

export type ModelConfig = z.infer<typeof ModelConfigSchema>;

/**
 * A model configuration as it arrives in a *write* — every field optional, so
 * that a patch which does not mention one keeps the stored value.
 *
 * The read schema above fills defaults; this one must not, because a default of
 * 0 here would overwrite a real price with nothing. The two are separate
 * shapes for the same reason the levels are filtered on only one side: a stored
 * value is read back as it is, and a value on its way in is checked.
 */
export const ModelConfigPatchSchema = z.object({
  upstreamId: z.string(),
  clientId: z.string(),
  displayName: z.string().optional(),
  /** Absent means "leave it as it is" — a patch that does not mention it must not re-file a model. */
  purpose: ModelPurposeSchema.optional(),
  contextLength: z.number().int().positive().optional(),
  maxOutputTokens: z.number().int().positive().optional(),
  inputCost: z.number().nonnegative().optional(),
  outputCost: z.number().nonnegative().optional(),
  /** Absent means "charge the input price"; 0 means the cache read is free. */
  cachedInputCost: z.number().nonnegative().optional(),
  cacheWriteCost: z.number().nonnegative().optional(),
  /**
   * A level is a value the model accepts, not the name of a field in the error
   * that said so — and an envelope's keys are exactly what a naive read picks
   * up. Filtered here, once, for every writer.
   */
  reasoningLevels: z
    .array(z.string().min(1).max(64))
    .max(24)
    .transform((levels) => sanitizeLevelList(levels))
    .optional(),
  enabled: z.boolean().optional(),
  /**
   * Whether this model acts on `reasoning_effort`. Optional, because a patch
   * that does not mention it must not turn somebody's working dropdown into a
   * disabled one.
   */
  reasoningEffortSupported: z.boolean().optional(),
  /** Absent means nobody has declared it; only an explicit false greys the switch. */
  thinkingSwitchSupported: z.boolean().optional(),
});
export type ModelConfigPatch = z.infer<typeof ModelConfigPatchSchema>;

/**
 * The same fields, every one of them optional — including the two identifiers.
 *
 * This is the shape a *merge* carries, as against the shape a *row* is. A
 * proposal that says "set this model's prices" names the model separately and
 * lists only the fields it changes, so requiring `upstreamId` and `clientId`
 * inside the patch would make every such proposal fail to apply — after the
 * administrator had already approved it, which is the worst moment a shape can
 * first turn out to be wrong.
 *
 * Separate from {@link ModelConfigSchema}, which describes a row that exists.
 */
export const ModelConfigMergePatchSchema = ModelConfigPatchSchema.partial();
export type ModelConfigMergePatch = z.infer<typeof ModelConfigMergePatchSchema>;
export const ProviderSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(64),
  kind: ProviderKindSchema,
  baseUrl: z.string().nullable(),
  encryptedApiKey: z.string().min(1), // base64
  // Simple client→upstream model name mapping (for backwards compatibility)
  modelMapping: z.record(z.string(), z.string()),
  // Detailed model configurations (context length, output, cost)
  modelConfigs: z.record(z.string(), ModelConfigSchema).optional().default({}),
  enabled: z.boolean(),
  priority: z.number().int(),
  // Optional per-provider HTTP headers (e.g. api-version for Azure).
  headers: z.record(z.string(), z.string()).optional().default({}),
  // Upstream format: responses (native), chat, or anthropic
  upstreamFormat: UpstreamFormatSchema.default("responses"),
  /**
   * Whether this provider serves the OpenAI-facing endpoints
   * (`/v1/chat/completions`, `/v1/responses`).
   */
  openaiEnabled: z.boolean().default(true),
  /**
   * Whether this provider ALSO serves the Anthropic Messages surface
   * (`/anthropic/v1/messages`, `/v1/messages`).   *
   * The two faces share the API key, model mapping and model configs — those
   * are identical for a given vendor, so configuring the same vendor twice
   * (once per protocol) is no longer necessary. Only the protocol and, usually,
   * the base URL differ.
   */
  anthropicEnabled: z.boolean().default(false),
  /**
   * Base URL for the Anthropic face. Empty means "derive it from `baseUrl`"
   * (one trailing `/v1` is stripped). Set it explicitly whenever the vendor's
   * Anthropic endpoint is a sub-path, e.g. `https://api.deepseek.com/anthropic`.
   */
  anthropicBaseUrl: z.string().nullable().default(null),
  /**
   * How the Anthropic face is served.
   *
   * - `native` — the vendor publishes its own `/v1/messages`, and the request
   *   goes out in Anthropic's shape. This is what the face has always meant.
   * - `translated` — the vendor speaks no Anthropic at all, and the gateway
   *   rewrites the request into the protocol it does speak.
   *
   * The two are different things rather than two spellings of one, so the
   * choice is the operator's: the gateway cannot know whether a vendor
   * publishes `/v1/messages`, and guessing would either 404 on a vendor that
   * does not or bypass the endpoint of one that does.
   */
  anthropicMode: z.enum(["native", "translated"]).default("native"),
  /**
   * Optional WebSocket address for OpenAI Realtime passthrough, e.g.
   * `wss://api.openai.com/v1/realtime`. When set, `/v1/realtime` frames for a
   * model on this provider are forwarded to that upstream verbatim; when empty,
   * the gateway runs its STT → text → TTS pipeline instead.
   */
  realtimeUrl: z.string().nullable().optional(),
  /**
   * The provider's wire protocols, one entry per compatibility interface it
   * serves.
   *
   * **A list, not a single document.** A provider that speaks both Chat
   * Completions and Anthropic Messages has two different parameter vocabularies
   * and two different sets of things to rename, and one of them is usually
   * OpenAI-shaped. A single spec could only ever describe one of them, and
   * choosing which meant choosing which interface the gateway stopped
   * configuring.
   *
   * The key is `protocol`, and the proxy picks the entry matching the surface
   * the client actually called. No entry for that surface means no policy —
   * the request is forwarded as sent, which is the right default and the reason
   * a provider needs none of this to be a working one.
   *
   * Stored as a JSON array. Empty and absent are both read as "no policy", so a
   * provider written before this existed needs no migration.
   */
  textSpecs: z.array(z.string()).default([]).optional(),
  /**
   * Which of this provider's two configurations is live: the faces alone
   * ("simple"), or the faces plus the per-interface rules ("advanced").
   *
   * Both are kept whichever is chosen — the inactive one is not thrown away, so
   * switching costs nothing and losing it is not possible. This field only says
   * which one the engine reads.
   *
   * `null` is the deliberate default rather than `"simple"`: a row written
   * before the field existed has rules and they were applying, so defaulting
   * the other way would silently switch every existing provider's rules off the
   * moment it was upgraded. `activeModeOf` reads null as "whatever it has
   * always done" — rules if it has any.
   */
  activeMode: z.enum(["simple", "advanced"]).nullable().default(null),
  /**
   * How each client surface reaches this provider — one entry per surface.
   *
   * The canonical answer to "which protocol is this row", replacing the five
   * columns that used to answer it between them. Each entry says one of three
   * things: not answered, passed through as it arrived, or routed to a dialect
   * through the hub.
   *
   * Stored as a JSON array. Empty is read as "this row predates the table", and
   * the columns that came before it are read instead — so a provider's traffic
   * cannot change because a column was added.
   */
  surfaceRoutes: z.array(z.string()).default([]).optional(),
  /**
   * Which configuration is in effect.
   *
   * `simple` — the route table decides. `advanced` — the upstream is declared
   * apart from the downstream, and each surface gets its own adaptation
   * document. `passthrough` — nothing is translated at all.
   *
   * `null` means "this row predates the choice, keep doing what it did".
   */
  protocolMode: z.enum(["simple", "advanced", "passthrough"]).nullable().default(null).optional(),
  /**
   * The dialects the vendor's own API speaks — the upstream, declared apart
   * from the downstream. Only advanced mode reads it; simple mode derives it
   * from the routes.
   */
  upstreamDialects: z.array(z.string()).default([]).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Provider = z.infer<typeof ProviderSchema>;

export type PublicProvider = Omit<Provider, "encryptedApiKey">;

/**
 * The protocol faces one provider exposes.
 *
 * A vendor that speaks both OpenAI and Anthropic protocols used to need two
 * provider rows (with the key, mapping and model configs duplicated). Both
 * faces now live on one row:
 *
 *   { openai: { format: "chat" },  anthropic: { baseUrl: "https://…" } }
 *   { openai: null,                anthropic: { baseUrl: "https://…" } }  // Anthropic only
 *   { openai: { format: "responses" }, anthropic: null }                    // OpenAI only
 *   { openai: { format: "anthropic" }, anthropic: { baseUrl: "https://…" } } // by translation
 *   { openai: { format: "gemini" },    anthropic: null }                    // by translation
 */
export interface ProviderFaces {
  /**
   * Non-null when the provider serves `/v1/chat/completions` and `/v1/responses`.
   *
   * `format: "anthropic"` and `format: "gemini"` mean the OpenAI surfaces are
   * served **by translation**: the gateway rewrites the request into that
   * vendor's shape and the answer back. It is the only way an Anthropic-only
   * or a Gemini-only vendor is reachable from an OpenAI, Responses or Gemini
   * client.
   */
  openai: { format: OpenAIFaceFormat } | null;
  /**
   * Non-null when the provider serves the Anthropic Messages surface.
   * `baseUrl` may be empty — the URL builder then falls back to the vendor
   * default (`https://api.anthropic.com`).
   *
   * `mode` says how the face is served: `native` (the vendor's own endpoint)
   * or `translated` (the gateway rewrites the request into the protocol the
   * vendor does speak).
   */
  anthropic: { baseUrl: string; mode: "native" | "translated" } | null;
}

/** Drop one trailing `/v1` so an OpenAI base can seed an Anthropic base. */
function stripTrailingV1(url: string): string {
  return url.replace(/\/+$/, "").replace(/\/v1$/, "");
}

export function providerFaces(provider: Provider): ProviderFaces {
  const defaults = defaultFaceFlags(provider.kind, provider.upstreamFormat);

  // `openaiEnabled`/`anthropicEnabled` are always set on rows that went through
  // the schema (`hashToProvider` derives them for legacy rows). The `undefined`
  // fallbacks keep hand-built objects honest.
  const openaiOn = provider.openaiEnabled ?? defaults.openaiEnabled;
  const anthropicOn = provider.anthropicEnabled ?? defaults.anthropicEnabled;

  /**
   * Whether this vendor's own protocol is Anthropic.
   *
   * `kind` is the primary carrier — a row created for Anthropic has always
   * been `kind: "anthropic"`. The `upstreamFormat` half is the older
   * encoding, kept so that a row written before the kind existed still says
   * what it is.
   */
  const nativeAnthropic =
    provider.kind === "anthropic" || provider.upstreamFormat === "anthropic";

  /**
   * Whether this vendor's own protocol is Gemini.
   *
   * Google publishes its own API, and it is not an OpenAI-compatible one: the
   * endpoint is `POST {base}/models/{model}:generateContent` and the body is
   * `contents`. A row that speaks it is reached by translating, the same way
   * an Anthropic-native row is.
   */
  const nativeGemini = provider.upstreamFormat === "gemini";

  // The dialect the gateway speaks to this vendor in — which is also the shape
  // the OpenAI surfaces are served in. Responses and Chat are native; Anthropic
  // and Gemini are **by translation**. The old code excluded the Anthropic rows
  // from this face altogether, which is what made a Claude model invisible to
  // an OpenAI client.
  const dialect: OpenAIFaceFormat = nativeAnthropic ? "anthropic" : provider.upstreamFormat;

  const openai = openaiOn ? { format: dialect } : null;

  const explicitAnthropicBase = provider.anthropicBaseUrl?.trim() ?? "";
  const derivedAnthropicBase = provider.baseUrl ? stripTrailingV1(provider.baseUrl) : "";
  const anthropicBaseUrl = explicitAnthropicBase || derivedAnthropicBase;
  // The face exists whenever it is enabled, even with an empty base URL: the
  // URL builder is the single place that decides what to fall back to (the
  // vendor default, `https://api.anthropic.com`). Rows may legitimately leave
  // the base unset — that is what pre-faces Anthropic providers did.
  // `upstreamFormat: "anthropic"` is itself a statement of protocol, so it
  // forces the face on. Without that, a legacy row whose flag got flipped off
  // would serve neither protocol and silently vanish from every surface.
  //
  // A Gemini-native row is the exception: Google's base has no Anthropic
  // endpoint under it, so the face needs a base URL of its own to exist at all.
  //
  // A **translated** face is served by the gateway, so the base URL is not
  // where the request goes — it is the row's own base, used by the dialect the
  // request is translated into.
  const anthropic =
    nativeAnthropic || (anthropicOn && (!nativeGemini || explicitAnthropicBase !== ""))
      ? { baseUrl: anthropicBaseUrl, mode: provider.anthropicMode }
      : null;

  return { openai, anthropic };
}

/**
 * Face flags implied by the pre-faces shape of a provider row.
 *
 * A row is Anthropic-only when it was created as `kind: "anthropic"` or with
 * `upstreamFormat: "anthropic"` — the historical way to add an Anthropic
 * interface for a vendor that already had an OpenAI provider row. Everything
 * else is OpenAI-only. Used wherever the explicit flags are absent: creating,
 * updating and reading rows written before these fields existed.
 */
export function defaultFaceFlags(
  kind: ProviderKind,
  upstreamFormat: UpstreamFormat,
): { openaiEnabled: boolean; anthropicEnabled: boolean } {
  const anthropicByDefault = kind === "anthropic" || upstreamFormat === "anthropic";
  return {
    openaiEnabled: !anthropicByDefault,
    anthropicEnabled: anthropicByDefault,
  };
}

// ---------------------------------------------------------------------------
// UsageLog
// ---------------------------------------------------------------------------

export const UsageLogSchema = z.object({
  id: z.string().min(1),
  apiKeyId: z.string().min(1),
  userId: z.string().min(1),
  providerId: z.string().min(1),
  model: z.string(),
  upstreamModel: z.string(),
  promptTokens: z.number().int().nonnegative(),
  completionTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative(),
  /**
   * Input tokens the upstream served from its own prompt cache.
   *
   * Optional so rows written before this existed keep parsing, and so "this
   * vendor reported no caching at all" is expressible as absent rather than 0 —
   * the two mean different things, and only the second is a claim.
   */
  cachedPromptTokens: z.number().int().nonnegative().optional(),
  /**
   * Input tokens written *into* the upstream's cache by this request.
   *
   * A separate column because it is priced separately and because "wrote 8000
   * tokens of cache" and "read 8000 tokens of cache" look identical in a usage
   * table and are opposite events.
   */
  cacheWriteTokens: z.number().int().nonnegative().optional(),
  /** 积分 consumed by this request, in integer 0.001-积分 units. */
  creditsUsed: z.number().int().nonnegative(),
  /**
   * Media items produced (images, videos, …). `0`/absent for chat calls.
   * Media is billed per item, not per token, so this is what makes
   * "what did that 4 张 cost me?" answerable.
   */
  images: z.number().int().nonnegative().optional(),
  /** Which media capability produced this row, when applicable. */
  capability: z.string().optional(),
  status: z.enum(["success", "error"]),
  errorMessage: z.string().nullable(),
  /**
   * `"usage"` means the upstream reported real token counts; `"estimated"`
   * means the stream ended without a usage frame and we billed by estimate.
   * Optional so older records keep parsing.
   */
  billingMode: z.enum(["usage", "estimated"]).optional(),
  createdAt: z.string(),
});
export type UsageLog = z.infer<typeof UsageLogSchema>;

// ---------------------------------------------------------------------------
// Validation results (used by proxy)
// ---------------------------------------------------------------------------

export type KeyValidationReason =
  | "ok"
  | "missing_key"
  | "key_not_found"
  | "key_disabled"
  | "key_force_disabled"
  | "key_expired"
  | "quota_exceeded_credits"
  | "quota_exceeded_tokens"
  | "model_not_allowed"
  /**
   * A plan key presented to a surface that does not forward plans. It is a
   * different credential, not a relay key with a wider model list, so this is
   * refused rather than treated as ordinary.
   */
  | "plan_key_wrong_surface";

export interface KeyValidationResult {
  ok: boolean;
  reason: KeyValidationReason;
  key?: ApiKey;
  user?: User;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function toPublicUser(user: User): PublicUser {
  const { passwordHash: _unused, ...rest } = user;
  void _unused;
  return rest;
}

export function toPublicProvider(provider: Provider): PublicProvider {
  const { encryptedApiKey: _unused, ...rest } = provider;
  void _unused;
  return rest;
}


/**
 * Provider with model configurations.
 * Extends the base Provider with detailed model settings.
 */
export interface ProviderWithModels {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string | null;
  enabled: boolean;
  priority: number;
  models: ModelConfig[];
  headers: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}
