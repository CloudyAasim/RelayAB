/**
 * src/lib/assistant/schema.ts
 *
 * Entities for the AI assistant: the per-user upstream configuration, the
 * conversation, and the pending-change queue.
 *
 * These live here rather than in `db/types.ts` because the proxy/billing core
 * and the assistant are separate bounded contexts — nothing in the request path
 * imports an assistant type, and the tables are only ever touched by the
 * assistant's own modules. The row↔entity mapping convention is the same one
 * `db/types.ts` uses: one Zod schema, read straight through on every load.
 */
import { z } from "zod";

import { MAX_SEARCH_RESULTS } from "./web-search";
import {
  AssistantMediaModelSchema,
  AssistantMediaProviderStoredSchema,
} from "./media-config";
import {
  AssistantRealtimeStoredSchema,
  publicRealtimeConfig,
} from "./realtime-config";

/**
 * How the user's own upstream speaks. Only OpenAI-compatible chat completions
 * is supported today; `protocol` exists so an Anthropic-style upstream can be
 * added without a second settings table, and so a stored row from a future
 * version fails validation loudly instead of being silently mis-routed.
 */
export const AssistantProtocolSchema = z.enum(["openai"]);
export type AssistantProtocol = z.infer<typeof AssistantProtocolSchema>;

export const AssistantSettingsSchema = z.object({
  userId: z.string().min(1),
  /**
   * Empty is allowed, and it means "not stored".
   *
   * The column is `NOT NULL` — SQLite cannot drop that without rebuilding the
   * table on a live deployment — so the account path, which by construction has
   * no upstream of its own, stores the empty string rather than the row not
   * existing. A row is needed to remember which model the account path uses,
   * and a fake base URL would be worse than an honest blank.
   */
  baseUrl: z.string(),
  encryptedApiKey: z.string(),
  model: z.string(),
  /** Which credential the next turn spends. NULL means the key path. */
  credentialMode: z.enum(["account", "key"]).nullable().default(null),
  /** The account path's model: one of this deployment's own. */
  accountModel: z.string().nullable().default(null),
  protocol: AssistantProtocolSchema.default("openai"),
  /** Extra headers some gateways require (e.g. an OpenAI org id). Never the key. */
  extraHeaders: z.record(z.string(), z.string()).default({}),
  /** Extra system instructions appended after the built-in prompt. */
  systemPrompt: z.string().max(8000).nullable().optional(),
  /** Free-form request fields merged into every Chat Completions body. */
  extraParams: z.record(z.string(), z.unknown()).optional(),
  /**
   * The model's own parameters, all optional.
   *
   * The assistant's model is the caller's own upstream rather than one of the
   * operator's provider rows, so nothing forced these to exist — and the
   * consequences were real: the history was bounded by a message count with
   * no idea what it weighed, and the upstream chose the answer length.
   *
   * **No defaults.** Absent means "do not send this", not "send a sensible
   * one": a defaulted temperature makes a model answer differently after a
   * deploy, and a defaulted output cap silently shortens long answers. These
   * are the caller's numbers about the caller's model, and `null` is how they
   * say "I have not decided".
   */
  /** Declared context window; the history is trimmed to fit it. */
  contextLength: z.number().int().positive().nullable().optional(),
  /** Sent as `max_tokens`; absent leaves the length to the upstream. */
  maxOutputTokens: z.number().int().positive().nullable().optional(),
  temperature: z.number().min(0).max(2).nullable().optional(),
  topP: z.number().min(0).max(1).nullable().optional(),
  /**
   * How hard the model thinks, as this model's own spelling of its levels.
   *
   * Free text rather than an enum, and nullable on top of that: the levels are
   * published per model, some models can switch thinking off, and a model that
   * does not think has none to publish. An enum would be a list that is wrong
   * for most of the models here, and wrong silently.
   */
  reasoningEffort: z.string().min(1).max(64).nullable().optional(),
  /**
   * Whether the model thinks, in the vendor's own spelling.
   *
   * Its own field rather than another value of `reasoningEffort` because on the
   * wire it is a different parameter with a different shape — a level answers
   * "how hard", this answers "whether at all", and a vendor that accepts one
   * does not accept the other.
   */
  thinkingType: z.string().min(1).max(64).nullable().optional(),
  /**
   * Whether new conversations start with web search on.
   *
   * Nullable rather than defaulted to true: a row written before this existed
   * must mean "the default", and the default is on — but an explicit `false`
   * is the user's choice and must survive. The composer's per-conversation
   * toggle overrides this for the conversation it is in.
   */
  webSearchDefault: z.boolean().nullable().optional(),
  /** How many results one search asks for. Null means six. */
  webSearchLimit: z.number().int().min(1).max(MAX_SEARCH_RESULTS).nullable().optional(),
  /**
   * The user's **own** search service, as one complete endpoint URL.
   *
   * Null or empty means "I have none", and the deployment's providers answer
   * instead. It is the user's own address and their own bill, so it is on
   * their own row and never in the deployment's provider table.
   */
  searchBaseUrl: z.string().nullable().optional(),
  /**
   * Which search backend the assistant uses.
   *
   * Null is the rule this feature started with: the user's own service when
   * there is an address, the deployment's otherwise. "deployment" is the
   * explicit "not mine, even though I have one" — a user whose own service is
   * down for a while still wants the assistant to search, and the address they
   * typed should not have to be thrown away to get there.
   */
  searchSource: z.enum(["deployment", "own"]).nullable().optional(),
  /**
   * Which of the **deployment's** search services the assistant searches with,
   * by its client-visible name.
   *
   * Null is "the one the deployment serves by default" — what every account
   * had before the services could be named. It only says anything when the
   * source is the deployment's: the user's own service is not one of the
   * deployment's services and has no name here.
   */
  searchServiceId: z.string().nullable().optional(),
  /** The key for that service, encrypted with the deployment's master key. */
  encryptedSearchApiKey: z.string().nullable().optional(),
  /** Per-user media providers configured in the assistant settings. */
  mediaProviders: z.array(AssistantMediaProviderStoredSchema).default([]),
  /** Per-user Realtime configuration for the assistant's voice mode. */
  realtime: AssistantRealtimeStoredSchema.nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AssistantSettings = z.infer<typeof AssistantSettingsSchema>;

export const PublicAssistantMediaProviderSchema = z.object({
  id: z.string(),
  name: z.string(),
  authMode: z.enum(["account", "gateway", "key"]),
  autoSelectAll: z.boolean(),
  templateId: z.string(),
  baseUrl: z.string(),
  hasApiKey: z.boolean(),
  models: z.array(AssistantMediaModelSchema),
});

/** Settings as the API returns them: the key is never echoed back. */
export const PublicAssistantSettingsSchema = AssistantSettingsSchema.omit({
  encryptedApiKey: true,
  encryptedSearchApiKey: true,
  mediaProviders: true,
  realtime: true,
}).extend({
  /** Whether a key is stored, so the UI can show "configured" without the value. */
  hasApiKey: z.boolean(),
  /** The same for the user's own search service's key. */
  hasSearchApiKey: z.boolean(),
  mediaProviders: z.array(PublicAssistantMediaProviderSchema).default([]),
  realtime: z
    .object({
      enabled: z.boolean(),
      mode: z.enum(["account", "gateway", "custom"]),
      baseUrl: z.string().nullable(),
      hasApiKey: z.boolean(),
      model: z.string(),
      voice: z.string().nullable(),
    })
    .nullable()
    .optional(),
});
export type PublicAssistantSettings = z.infer<typeof PublicAssistantSettingsSchema>;

export const AssistantThreadSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  title: z.string(),
  /**
   * This conversation's web-search choice.
   *
   * `null` means "inherit the user's default" — the same distinction the
   * settings column makes, and the reason the composer can show a per-thread
   * state without having to write a value on every thread ever created.
   */
  webSearch: z.boolean().nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AssistantThread = z.infer<typeof AssistantThreadSchema>;

/** One spoken turn in a Realtime voice conversation. */
export const RealtimeVoiceTurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  text: z.string().max(40_000),
  transcript: z.string().max(40_000).optional(),
});
export type RealtimeVoiceTurn = z.infer<typeof RealtimeVoiceTurnSchema>;

/** A Realtime voice conversation, kept separate from the text assistant's. */
export const AssistantRealtimeThreadSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  title: z.string(),
  turns: z.array(RealtimeVoiceTurnSchema).max(500).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AssistantRealtimeThread = z.infer<typeof AssistantRealtimeThreadSchema>;

export const AssistantRoleSchema = z.enum(["user", "assistant", "tool"]);
export type AssistantRole = z.infer<typeof AssistantRoleSchema>;

/**
 * One OpenAI-shaped tool call, kept verbatim so the next request can replay the
 * exact call the model made. Re-serialising it from a narrower shape would lose
 * provider-specific fields and break the protocol on the following turn.
 */
export const ToolCallSchema = z.object({
  id: z.string(),
  type: z.string().default("function"),
  function: z.object({
    name: z.string(),
    arguments: z.string(),
  }),
});
export type ToolCall = z.infer<typeof ToolCallSchema>;

/**
 * Files a user attached to a message.
 *
 * Kept beside `content` rather than inside it. A screenshot is 200 KB of
 * base64 that the model does not need in the stored transcript, and the same
 * argument that keeps tool artefacts out of `content` keeps uploads out of it.
 * The bytes live in `assistant_artifacts`; this is the reference to them, which
 * is what lets the conversation show the picture and the next turn still have
 * it available.
 */
export const MessageAttachmentSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["image", "audio", "video", "document"]),
  contentType: z.string(),
  url: z.string(),
  bytes: z.number().nullable(),
  name: z.string(),
});
export type MessageAttachment = z.infer<typeof MessageAttachmentSchema>;

export const AssistantMessageSchema = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  role: AssistantRoleSchema,
  content: z.string(),
  /** The thinking, or null for a turn that had none or predates the column. */
  reasoning: z.string().nullable().default(null),
  toolCalls: z.array(ToolCallSchema).default([]),
  toolCallId: z.string().nullable().default(null),
  toolName: z.string().nullable().default(null),
  attachments: z.array(MessageAttachmentSchema).default([]),
  createdAt: z.string(),
});
export type AssistantMessage = z.infer<typeof AssistantMessageSchema>;

/**
 * What the assistant is allowed to *propose*. It can never write provider
 * configuration itself — every one of these lands in `assistant_actions` and
 * waits for a human.
 */
export const AssistantActionKindSchema = z.enum([
  "provider.update",
  "provider.create",
  "media_provider.update",
  "media_provider.create",
  // The search backends. The third provider family, and the one the assistant
  // could not touch at all until now: it could list and change chat providers
  // and media providers, but not the search ones. Three kinds of provider and
  // two of them manageable is an inconsistency, not a design.
  "search_provider.update",
  "search_provider.create",
  // A local plan ("其它服务商"): the high-concurrency translation services.
  // Its per-model forced parameters are edited here rather than through the
  // ordinary provider tools, which have no concept of a plan pool.
  "local_plan.update",
  // The operator's own documentation chapter. A whole-list replacement like the
  // others, and for the same reason: the diff is the only thing between the
  // model and somebody's own writing disappearing.
  "doc_pages.update",
]);
export type AssistantActionKind = z.infer<typeof AssistantActionKindSchema>;

export const AssistantActionStatusSchema = z.enum([
  "pending",
  "applied",
  "rejected",
  "failed",
]);
export type AssistantActionStatus = z.infer<typeof AssistantActionStatusSchema>;

export const AssistantActionSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  kind: AssistantActionKindSchema,
  targetId: z.string().nullable().default(null),
  summary: z.string(),
  /** Exactly what will be handed to the provider layer on approval. */
  args: z.string(),
  /** Rendered before/after preview. Stored so the decision outlives the page. */
  diff: z.string(),
  status: AssistantActionStatusSchema.default("pending"),
  result: z.string().nullable().default(null),
  createdAt: z.string(),
  resolvedAt: z.string().nullable().default(null),
});
export type AssistantAction = z.infer<typeof AssistantActionSchema>;

// ---------------------------------------------------------------------------
// Row mapping
// ---------------------------------------------------------------------------

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    // A corrupt column must not take down the read; the schema's defaults and
    // the caller's own validation take over.
    return fallback;
  }
}

export function rowToAssistantSettings(row: Record<string, unknown>): AssistantSettings {
  return AssistantSettingsSchema.parse({
    userId: row.user_id,
    baseUrl: row.base_url,
    encryptedApiKey: row.encrypted_api_key,
    model: row.model,
    credentialMode: (row.credential_mode as "account" | "key" | null) ?? null,
    accountModel: (row.account_model as string | null) ?? null,
    protocol: row.protocol,
    extraHeaders: parseJson(row.extra_headers, {}),
    systemPrompt: (row.system_prompt as string | null) ?? null,
    extraParams: parseJson(row.extra_params, {}),
    // Passed through as null rather than coerced: absent and 0 are different
    // for `temperature`, and only one of them is a number the upstream wants.
    contextLength: (row.context_length as number | null) ?? null,
    maxOutputTokens: (row.max_output_tokens as number | null) ?? null,
    temperature: (row.temperature as number | null) ?? null,
    topP: (row.top_p as number | null) ?? null,
    reasoningEffort: (row.reasoning_effort as string | null) ?? null,
    thinkingType: (row.thinking_type as string | null) ?? null,
    webSearchDefault:
      row.web_search_default === null || row.web_search_default === undefined
        ? null
        : Number(row.web_search_default) !== 0,
    webSearchLimit:
      row.web_search_limit === null || row.web_search_limit === undefined
        ? null
        : Number(row.web_search_limit),
    searchBaseUrl: (row.search_base_url as string | null) ?? null,
    searchSource:
      (row.search_source as "deployment" | "own" | null | undefined) ?? null,
    searchServiceId: (row.search_service_id as string | null) ?? null,
    encryptedSearchApiKey: (row.encrypted_search_api_key as string | null) ?? null,
    mediaProviders: parseMediaProviders(row.media_providers),
    realtime: parseRealtime(row.realtime_config),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function parseMediaProviders(raw: unknown): AssistantSettings["mediaProviders"] {
  const parsed = AssistantMediaProviderStoredSchema.array().safeParse(parseJson(raw, []));
  return parsed.success ? parsed.data : [];
}

function parseRealtime(raw: unknown): AssistantSettings["realtime"] {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null) return null;
    const result = AssistantRealtimeStoredSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function toPublicAssistantSettings(s: AssistantSettings): PublicAssistantSettings {
  const { encryptedApiKey, encryptedSearchApiKey, mediaProviders, realtime, ...rest } = s;
  void encryptedApiKey;
  void encryptedSearchApiKey;
  void mediaProviders;
  void realtime;
  return {
    ...rest,
    hasApiKey: Boolean(s.encryptedApiKey),
    hasSearchApiKey: Boolean(s.encryptedSearchApiKey),
    mediaProviders: s.mediaProviders.map((provider) => ({
      id: provider.id,
      name: provider.name,
      authMode: provider.authMode,
      autoSelectAll: provider.autoSelectAll,
      templateId: provider.templateId,
      baseUrl: provider.baseUrl,
      hasApiKey: Boolean(provider.encryptedApiKey),
      models: provider.models,
    })),
    realtime: publicRealtimeConfig(s.realtime),
  };
}

export function rowToAssistantThread(row: Record<string, unknown>): AssistantThread {
  return AssistantThreadSchema.parse({
    id: row.id,
    userId: row.user_id,
    title: row.title,
    webSearch:
      row.web_search === null || row.web_search === undefined
        ? null
        : Number(row.web_search) !== 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export function rowToAssistantRealtimeThread(
  row: Record<string, unknown>,
): AssistantRealtimeThread {
  return AssistantRealtimeThreadSchema.parse({
    id: row.id,
    userId: row.user_id,
    title: row.title,
    turns: parseJson(row.turns, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export function rowToAssistantMessage(row: Record<string, unknown>): AssistantMessage {
  return AssistantMessageSchema.parse({
    id: row.id,
    threadId: row.thread_id,
    role: row.role,
    content: row.content,
    // Absent on every row written before the column existed, which is correct:
    // those turns either had no reasoning or lost it before it could be stored.
    reasoning: (row.reasoning as string | null) ?? null,
    toolCalls: parseJson(row.tool_calls, []),
    toolCallId: row.tool_call_id ?? null,
    toolName: row.tool_name ?? null,
    attachments: parseJson(row.attachments, []),
    createdAt: row.created_at,
  });
}

export function rowToAssistantAction(row: Record<string, unknown>): AssistantAction {
  return AssistantActionSchema.parse({
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    targetId: row.target_id ?? null,
    summary: row.summary,
    args: row.args,
    diff: row.diff,
    status: row.status,
    result: row.result ?? null,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at ?? null,
  });
}
