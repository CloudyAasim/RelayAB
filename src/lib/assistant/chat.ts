/**
 * src/lib/assistant/chat.ts
 *
 * The turn loop: ask the model, run whatever tools it asked for, feed the
 * results back, repeat until it answers in prose.
 *
 * Three guards shape it:
 *
 *  - **Tool errors are results, not exceptions.** A failing tool comes back to
 *    the model as text describing the failure, so the model can explain it or
 *    try something else. Letting it throw would end the turn and lose whatever
 *    the assistant had already worked out.
 *  - **A round ceiling that is out of the way.** It used to be eight, which is
 *    below what a real task needs: look up the model, read the provider, probe
 *    the host, propose the change — that is four rounds before the conversation
 *    has even started, and the turn ended mid-thought with a message about a
 *    budget the reader had never heard of. It is high now, and the loop shapes
 *    that actually go wrong are caught on their own terms instead.
 *  - **Progress, not budget.** A model that calls the same tool with the same
 *    arguments three rounds running is not working, it is stuck, and no round
 *    count can tell the two apart. So that is checked directly, along with a
 *    wall-clock deadline — the two failures that would otherwise hang a request
 *    open and run up an upstream bill.
 */
import { prepareImageForModel } from "./image-inline";
import { callAssistantModel, UpstreamError, type ChatMessage, type ContentPart, type UpstreamTurn, type UpstreamTransport } from "./client";
import { normalizeToolArguments } from "./tool-arguments";
import { toolDefinitions, executeTool, type ToolContext } from "./tools";
import { systemPrompt } from "./prompts";
import type { ResolvedCredential } from "./credentials";
import type { RawArtifact, SecureKeyRequest, UserQuestion } from "./tools";
import { artifactRef, getAssistantArtifact, saveAssistantArtifact, type ArtifactRef } from "../db/assistant-artifacts";
import { decryptSecret } from "../crypto/secrets";
import {
  appendAssistantMessage,
  listAssistantMessages,
  touchAssistantThread,
  isThreadUntouched,
  renameAssistantThread,
} from "../db/assistant";
import type { AssistantSettings, AssistantThread, MessageAttachment } from "./schema";
import { modelParamsForRequest, type AssistantModelParams, type AssistantReasoningEffort } from "./config";
import type { Locale } from "../i18n/dict";
import { DEFAULT_LOCALE, translate } from "../i18n/dict";
import type { DocPage } from "../docs/custom";
import type { AuthedUser } from "../auth/session";
import { TOOL_FAILURE_PREFIX } from "./tool-failure";

/**
 * Out of the way on purpose.
 *
 * A ceiling the reader is told about rather than a silent one — an unbounded loop
 * is a hung request and an unbounded upstream bill. It is set high enough that
 * what ends a turn is `MAX_TURN_MS`, which is the ceiling the interface actually
 * promises. The guards below exist for a model that is not making progress; this
 * one is a backstop behind them, not a limit anyone should meet.
 */
export const MAX_ROUNDS = 400;

/**
 * The same call, with the same arguments, this many rounds running.
 *
 * This was three, then four, and a real task kept tripping it: a configuration
 * job legitimately re-reads the same configuration after each write, and a
 * documentation job re-reads the same page after each edit. At four, a model
 * doing the right thing was told it was stuck.
 *
 * Thirty is not a tuning compromise. A model with somewhere to go interleaves
 * different calls, and thirty of the *identical* one in a row with nothing
 * between them is not a complex task — it is a loop, and the time ceiling stops
 * it either way. This exists so a stuck model does not sit on the connection for
 * half an hour; it is not a limit real work should meet, and it was never the
 * thing stopping a long turn.
 */
export const MAX_IDENTICAL_CALLS = 30;

/**
 * A turn nobody would sit and wait for.
 *
 * Ten minutes was below what a real configuration job takes. Reading a vendor's
 * price list, cross-checking it against a model list, comparing two generations
 * of the same family and writing five pages of documentation is a long
 * afternoon's work compressed into one turn, and cutting it off at ten minutes
 * produced an answer that stopped mid-job with nothing said about it — the worst
 * of the three outcomes, because the conversation looks finished and is not.
 *
 * Thirty is a ceiling rather than a target. The loop guard above is what stops a
 * turn that is not making progress; this stops one that is making progress too
 * slowly to finish, which is the rarer case and the one that was firing.
 */
export const MAX_TURN_MS = 30 * 60 * 1000;

/**
 * How much history to replay, oldest dropped rather than half a message cut.
 *
 * Forty was very short beside a window this size, and the summariser it falls
 * back to wrote 512 tokens, so a long conversation lost most of itself and then
 * kept a scrap of what it lost. Both numbers moved together: more turns to keep,
 * and a summary with room to be worth reading.
 */
export const MAX_HISTORY_MESSAGES = 200;

/** No parameters configured — nothing to put on the request. */
const EMPTY_PARAMS: AssistantModelParams = {
  contextLength: null,
  maxOutputTokens: null,
  temperature: null,
  topP: null,
  reasoningEffort: null,
  thinkingType: null,
};

/**
 * Fit the history to the message cap, and to a budget.
 *
 * The cap alone was not a bound on anything real: forty messages of a long
 * conversation, plus an image, plus a documentation page the model read, is
 * already more than a 32k model will take — and the failure is an upstream 400
 * on somebody's turn rather than a shorter conversation.
 *
 * **A declared window replaces the fallback; it does not meet it.** The
 * fallback below is a system valve, sized for a conversation rather than for
 * the largest model anyone might point this at. The moment the caller states
 * their model's actual window, that valve stops being a guess and their number
 * is the one. Taking the smaller of the two instead would be the quiet version
 * of the same bug: somebody declares 200k and still gets a 24k conversation,
 * with nothing on screen to say so.
 *
 * Whole messages are dropped from the front, never a message cut in half:
 * half a tool result is a fact the model will act on.
 */
function fitToWindow<T extends { role: string; content: string }>(
  history: readonly T[],
  contextLength?: number | null,
): { kept: T[]; dropped: T[] } {
  const recent = history.slice(-MAX_HISTORY_MESSAGES);

  // Roughly four characters per token is the same conversion the estimator
  // below uses, so the budget and the measurement cannot disagree.
  const budgetChars = Math.max(0, historyBudgetTokens(contextLength) * 4);
  const kept: T[] = [];
  let used = 0;
  for (let i = recent.length - 1; i >= 0; i--) {
    const cost = recent[i].content.length;
    if (used + cost > budgetChars) break;
    used += cost;
    kept.unshift(recent[i]);
  }
  // Always keep the newest message, even when it alone overruns the budget.
  // Dropping the turn somebody just typed and answering without it would be
  // worse than sending something too long.
  if (kept.length === 0 && recent.length > 0) {
    return { kept: [recent[recent.length - 1]], dropped: recent.slice(0, -1) };
  }

  /*
   * Never start the window on a tool result.
   *
   * A tool message is an *answer* to a call the model made; replayed without the
   * call it answers, upstreams reject the whole turn — and the ones that do not
   * reject it hand the model an answer to a question it never asked. Walking
   * back to the first non-tool message is what keeps the window valid, and it
   * costs a couple of turns rather than the conversation.
   *
   * The "while" rather than an "if": a tool result can be preceded by more of
   * them, and only the first one of the run matters.
   */
  let first = 0;
  while (first < kept.length && kept[first].role === "tool") first += 1;
  const window = first > 0 ? kept.slice(first) : kept;
  // What the cut removed, and what the tool-boundary walk-back removed with it.
  return { kept: window, dropped: recent.slice(0, recent.length - window.length) };
}

/**
 * How many tokens of history this conversation may carry.
 *
 * The window the caller declared, less what the system prompt and the answer
 * still need — or, when they have declared nothing, the fallback below.
 */
function historyBudgetTokens(contextLength?: number | null): number {
  if (typeof contextLength === "number" && contextLength > 0) {
    return Math.max(0, contextLength - RESERVED_TOKENS);
  }
  return HISTORY_BUDGET_TOKENS;
}

/**
 * The fallback history budget, in tokens, for a model whose window nobody has
 * stated.
 *
 * Sized for a conversation that is long rather than for the largest model
 * anyone might point this at: the model is the caller's own and its window is
 * whatever that vendor says. What this stops is the case where a long thread
 * becomes an upstream 400 on somebody's turn. Set the context window in the
 * settings and this stops applying.
 */
const HISTORY_BUDGET_TOKENS = 24_000;

/**
 * Condense the part of the conversation that no longer fits.
 *
 * The prompt asks for what a later turn cannot do without — decisions, names,
 * numbers, what was asked and not answered — rather than for a narrative. A
 * summary that reads well and drops a decision is worse than no summary,
 * because it looks like context.
 *
 * `system` is the role on purpose: it can be placed in front of the window
 * without being a tool result, so it cannot unpair a call and its answer.
 */
async function summariseDropped(args: {
  upstream: {
    model: string;
    baseUrl?: string;
    apiKey?: string;
    extraHeaders?: Record<string, string>;
    extraParams?: Record<string, unknown>;
    transport?: UpstreamTransport;
  };
  dropped: Array<{ role: string; content: string }>;
  /** The reader's language: the memo is read by the assistant that continues. */
  locale?: Locale;
  onText?: (delta: string) => void;
  /** The turn's abort signal, so a stop during compaction does not wait it out. */
  signal?: AbortSignal;
}): Promise<string | null> {
  const transcript = args.dropped
    .map((m) => `${m.role}: ${m.content}`)
    .join("\n")
    .slice(-SUMMARY_INPUT_CHARS);
  if (transcript.length < SUMMARY_MIN_CHARS) return null; // not worth a call

  try {
    const turn = await callAssistantModel({
      model: args.upstream.model,
      ...(args.upstream.baseUrl ? { baseUrl: args.upstream.baseUrl } : {}),
      ...(args.upstream.apiKey ? { apiKey: args.upstream.apiKey } : {}),
      ...(args.upstream.extraHeaders ? { extraHeaders: args.upstream.extraHeaders } : {}),
      ...(args.upstream.extraParams ? { extraParams: args.upstream.extraParams } : {}),
      ...(args.upstream.transport ? { transport: args.upstream.transport } : {}),
      maxTokens: SUMMARY_MAX_TOKENS,
      // Without this the call has no deadline at all — see SUMMARY_TIMEOUT_MS.
      timeoutMs: SUMMARY_TIMEOUT_MS,
      ...(args.signal ? { signal: args.signal } : {}),
      messages: [
        {
          role: "system",
          // In the reader's language: the memo is read by the assistant that
          // carries the conversation on, and that assistant speaks the reader's
          // language.
          content: translate(
            args.locale ?? DEFAULT_LOCALE,
            "assistant.message.summariseInstruction",
          ),
        },
        { role: "user", content: transcript },
      ],
    });
    const text = turn.content.trim();
    return text.length > 0 ? text : null;
  } catch {
    // Compression is a nicety. A conversation that worked before must not stop
    // working because the summary call did.
    return null;
  }
}

/** The frame the summary is delivered in. */
function summaryHeader(locale: Locale | undefined): string {
  return translate(locale ?? DEFAULT_LOCALE, "assistant.message.summaryHeader");
}

/** Below this, dropping is cheaper than summarising. */
const SUMMARY_MIN_CHARS = 2_000;
/** What is fed to the summariser; the rest of the prefix is already gone. */
const SUMMARY_INPUT_CHARS = 12_000;
const SUMMARY_MAX_TOKENS = 2_000;

/**
 * How long the summary call may take, on its own clock.
 *
 * `callAssistantModel` arms a deadline only when the caller passes one
 * (`client.ts:183`) — the streaming path has no default, unlike its
 * non-streaming sibling at `client.ts:484`. This call passed nothing, so an
 * upstream that accepts the connection and then never sends a frame held the
 * turn open indefinitely: `MAX_TURN_MS` is checked at the bottom of the *tool*
 * loop, and this runs before that loop is entered, so the one ceiling the turn
 * has never applied here. The route's keep-alive kept firing every 25s, so
 * nothing timed the connection out either, and a few such turns pinned the box.
 *
 * Its own budget rather than the turn's, because `summariseDropped` is called
 * before `startedAt` exists — and because a summary is optional by design (see
 * the catch in there): it is never worth a wait long enough to look like a hang.
 */
const SUMMARY_TIMEOUT_MS = 45_000;

/** Held back from a declared window for the system prompt and the answer. */
const RESERVED_TOKENS = 4_000;

/**
 * The ceiling on one tool result.
 *
 * Sized against the largest payload a tool legitimately returns, which is
 * `fetch_page`: a vendor's API reference is tens of thousands of characters of
 * prose and tables, and the model can only quote it if it can read it.
 *
 * It used to be 24,000, chosen against the *media provider* configuration — a
 * few thousand characters — and that was the wrong yardstick. A 200k HTML page
 * came back at 24k, which is twelve percent of it, cut mid-sentence. The visible
 * result was a model that fetched the same documentation four and five times,
 * each time seeing a different fragment, and said so: the fetches were being
 * truncated, and it kept trying to get past the truncation by fetching again.
 * That is a loop caused by a limit, not by the model, and it is also most of
 * what made a long configuration turn look like it was stopping on its own.
 *
 * 60,000 fits a full vendor reference page for a single tool call. The
 * per-turn ceiling below is what bounds a turn that reads many of them; raising
 * this is about not corrupting one result, not about removing a limit.
 *
 * It was 200,000 while this paragraph said 60,000 — the third time today that a
 * number's stated reason had stopped matching the number. Putting it back to
 * 60,000 is *not* the fix, though, and the guard is right to refuse: the media
 * provider listing does not fit in 60,000 characters, and a truncation lands
 * wherever it lands. Cutting a spec in half produces a proposal that looks
 * complete and is not — already tried once, and the approval caught it.
 *
 * The real problem is upstream of this constant: one tool call is allowed to
 * be 200,000 characters — about 50,000 tokens — while the history the summariser
 * watches is 200 *messages*, roughly 40,000 characters of ordinary conversation.
 * The two units never meet, so a turn can put half a context window into two
 * messages and the summariser is never going to notice. That is a defect in when
 * compaction triggers, not in how much one result may hold.
 */
export const MAX_TOOL_RESULT_CHARS = 200_000;

/**
 * What makes a tool call the *same* call.
 *
 * Key order is not identity: a model that re-emits `{a,b}` as `{b,a}` has not
 * learned anything, and treating it as a new call would let a stuck loop run
 * forever. Unparseable arguments are compared as written, which is the only
 * honest thing to do with them.
 */
export function callSignature(name: string, args: string): string {
  let canonical = args;
  try {
    const parsed: unknown = JSON.parse(args);
    const sort = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(sort);
      if (v && typeof v === "object") {
        return Object.fromEntries(
          Object.entries(v as Record<string, unknown>)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([k, val]) => [k, sort(val)]),
        );
      }
      return v;
    };
    canonical = JSON.stringify(sort(parsed)) ?? args;
  } catch {
    /* not JSON — compare as written */
  }
  return `${name}(${canonical})`;
}

/**
 * The call that is repeating at the tail of this turn, if any.
 *
 * `limit` identical signatures in a row is the shape of a model that is not
 * making progress. Two in a row is normal — read a provider, then act on it —
 * so the threshold is three.
 */
export function repeatedCall(
  signatures: readonly string[],
  limit: number = MAX_IDENTICAL_CALLS,
): string | null {
  if (limit < 2 || signatures.length < limit) return null;
  const tail = signatures.slice(-limit);
  return tail.every((s) => s === tail[0]) ? tail[0] : null;
}

/** `generate_image({"prompt":"a"})` → `generate_image`, for a message a person reads. */
function toolNameOf(signature: string): string {
  const at = signature.indexOf("(");
  return at === -1 ? signature : signature.slice(0, at);
}

/**
 * Field names that hold a secret, whatever the model was told.
 *
 * The tools have no parameter a key could go in, which makes the stored action
 * safe. It does not make the *transcript* safe: the model's tool call is
 * persisted verbatim, so a model that ignored the instruction and passed an
 * `apiKey` anyway would write a plaintext key into `assistant_messages` — and
 * that is the row every later turn replays.
 *
 * So the field is redacted on the way to the database. The model still sees its
 * own argument in the live request, so nothing about the turn's behaviour
 * changes; only the copy that outlives it is scrubbed.
 *
 * **Structural, not textual.** This used to be a regex over the raw JSON text,
 * and a regex cannot tell a key from the same characters inside a string value:
 * `{"note":"she said \"token\":\"abc\""}` had its closing quote eaten, the stored
 * arguments became unparseable, and every later turn replayed them — which is
 * one of the ways a vendor answers `arguments must be valid JSON`. Parsing and
 * walking the object cannot make that mistake.
 */
const SECRET_FIELD_NAME = /^(?:api[_-]?key|secret|password|token)$/i;

const REDACTED = "***";

function redactValue(value: unknown): { value: unknown; changed: boolean } {
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const out = redactValue(item);
      changed ||= out.changed;
      return out.value;
    });
    return { value: next, changed };
  }
  if (value && typeof value === "object") {
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_FIELD_NAME.test(key)) {
        next[key] = REDACTED;
        changed = true;
        continue;
      }
      const out = redactValue(val);
      changed ||= out.changed;
      next[key] = out.value;
    }
    return { value: next, changed };
  }
  return { value, changed: false };
}

/**
 * Redact a tool call's arguments, keeping them parseable.
 *
 * Unchanged arguments are returned **byte for byte** — the protocol replays
 * them, and reformatting a call that held no secret would be its own bug.
 * Unparseable arguments are left alone: `normalizeToolArguments` replaces them
 * with `{}` before they are ever sent, so there is nothing here to rescue.
 */
function redactArguments(raw: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return raw;
  }
  const { value, changed } = redactValue(parsed);
  return changed ? JSON.stringify(value) : raw;
}

/** The tool calls as they are stored, with anything key-shaped taken out. */
export function redactToolCalls(
  toolCalls: UpstreamTurn["toolCalls"],
): UpstreamTurn["toolCalls"] {
  return toolCalls.map((call) => ({
    // Spelled out, not spread: the row keeps the protocol's three fields, and
    // `invalidArguments` is a fact about the live turn, not about the call.
    id: call.id,
    type: call.type,
    function: {
      name: call.function.name,
      arguments: redactArguments(call.function.arguments),
    },
  }));
}

export interface ChatEvent {
  type:
    | "delta"
    | "reasoning"
    | "tool"
    | "done"
    | "error"
    | "action"
    | "artifact"
    | "question"
    | "secureKey";
  text?: string;
  toolName?: string;
  data?: unknown;
  /** Media a tool just produced, so the conversation can show it as it lands. */
  artifacts?: ArtifactRef[];
  /**
   * A question the assistant put to the person.
   *
   * Its own event rather than a `tool` one because the reader has to *answer*
   * it: an option list and a free-form box are not something a transcript line
   * can express, and rendering the question as ordinary text is what made the
   * free-model gate dead-end — the refusal said "confirm and say again", and
   * saying again meant knowing a key format the interface never showed.
   */
  question?: UserQuestion;
  /** A secure-key request the assistant put to the user; metadata only. */
  secureKey?: SecureKeyRequest;
}

export interface RunChatOptions {
  user: AuthedUser;
  /**
   * The user's own upstream, for the key path.
   *
   * Optional because the account path does not have one: it runs the turn
   * through this deployment's own proxy in-process and names no address and no
   * secret at all. See {@link RunChatOptions.inProcessUpstream}.
   */
  settings?: AssistantSettings;
  /**
   * Where the turn goes when there is no stored upstream — the account path.
   *
   * Carries the model to ask for and the transport that reaches it. The route
   * builds it from the credential the user already authorised, which is why it
   * can exist at all: that credential has no plaintext to put in a header
   * (`db/assistant-keys.ts`), so it is handed to the proxy directly.
   *
   * Exactly one of `settings` and this is used. `settings` wins when both are
   * present, so a half-configured account path cannot silently change which
   * vendor a conversation runs on.
   */
  inProcessUpstream?: { model: string; transport: UpstreamTransport };
  /**
   * The model's own parameters, when they are not already on `settings`.
   *
   * They are one setting wherever they are read from, so the account path —
   * which has no stored upstream to carry them — gets them here instead. The
   * parameters belong to the model the person chose, not to the credential that
   * pays for it, and a setting that only works on one of the two paths is half a
   * setting.
   */
  modelParams?: AssistantModelParams;
  /** Advanced request settings on the account path (no stored settings row). */
  requestConfig?: import("./config").AssistantRequestConfig;
  thread: AssistantThread;
  message: string;
  /**
   * Files the user attached to this turn, already stored as artefacts.
   *
   * The bytes never appear here — only references. That keeps a 2 MB
   * screenshot out of the stored transcript, which is the same rule tool
   * artefacts follow, and it is the route the conversation renders from.
   */
  attachments?: MessageAttachment[];
  /**
   * What the tools are allowed to spend, already resolved by the route.
   *
   * Required rather than optional, so every call site has to decide. An earlier
   * version inferred a credential here — reusing the assistant's own upstream key
   * whenever it happened to point at this deployment — which made the feature
   * work without asking but also meant a switch the user had turned off kept
   * working. Resolving it once, in the route, is what makes the switch real.
   */
  credential: ResolvedCredential;
  /** Resolved by the route while the request context is still live. */
  gatewayBase?: string;
  /**
   * The reader's language, resolved by the route.
   *
   * The route has to do it, because the tool loop runs inside a stream callback
   * where `next/headers` no longer resolves. A documentation tool that answered
   * in the wrong language would be worse than not having one.
   */
  locale?: Locale;
  /** The operator's own documentation pages, resolved by the route. */
  docPages?: DocPage[];
  /**
   * Whether this turn may search. Resolved by the route from the composer's
   * per-conversation choice, the user's default, and the deployment's switch.
   * Defaults to on so a caller that says nothing keeps the old behavior.
   */
  webSearchEnabled?: boolean;
  /**
   * Why this turn may not search.
   *
   * Resolved by the route, because only the route knows all three: the
   * composer's per-conversation choice, the administrator's switch and
   * whether this account has a search backend of its own.
   */
  webSearchDisabledReason?: "user" | "admin" | "no_backend";
  /** The user's preferred result count, clamped by the tool. */
  webSearchLimit?: number;
  /** The user's own media providers, from the assistant settings. */
  assistantMedia?: import("./media-config").AssistantMediaProviderStored[];
  signal?: AbortSignal;
  emit: (event: ChatEvent) => void;
}

/**
 * Persist what a tool produced and hand back short references to it.
 *
 * A row per artefact, owned by the user and cascading with their thread. The
 * failure path is deliberately quiet: a conversation that cannot store a picture
 * still gets the tool's text, because losing the transcript over an unwritable
 * blob would be a much worse outcome than a missing image.
 */
async function storeArtifacts(args: {
  userId: string;
  threadId: string;
  artifacts: RawArtifact[];
}): Promise<ArtifactRef[]> {
  const refs: ArtifactRef[] = [];
  for (const artifact of args.artifacts) {
    try {
      const saved = await saveAssistantArtifact({
        userId: args.userId,
        threadId: args.threadId,
        kind: artifact.kind,
        contentType: artifact.contentType,
        ...(artifact.url ? { url: artifact.url } : {}),
        ...(artifact.base64 ? { bytes: new Uint8Array(Buffer.from(artifact.base64, "base64")) } : {}),
      });
      refs.push(artifactRef(saved));
    } catch {
      // Skip this one and keep the rest.
    }
  }
  return refs;
}

/**
 * Add the references to a tool's JSON result, leaving anything that is not
 * parseable JSON alone — a refusal message is prose, and rewriting it as JSON
 * would only confuse the model.
 */
function withArtifactRefs(content: string, refs: ArtifactRef[]): string {
  try {
    const parsed: unknown = JSON.parse(content);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return content;
    return JSON.stringify({ ...(parsed as Record<string, unknown>), artifacts: refs }, null, 2);
  } catch {
    return content;
  }
}

export async function runChat(opts: RunChatOptions): Promise<void> {
  const { user, settings, thread, message, credential, signal, emit } = opts;
  /**
   * The reader's language, once.
   *
   * Everything the assistant says on its own — the prompt, the summary frame,
   * the refusals — is in it. The deployment's own data (a model's name, a
   * provider's row, a documentation page) stays in the deployment's language;
   * the prompt tells the model to relay those in the reader's.
   */
  const locale = opts.locale ?? DEFAULT_LOCALE;
  // Which of the two upstreams this turn uses, decided once. The stored upstream
  // wins when both are present, and the account path is the one that has no key
  // to decrypt at all — so this cannot be left as a field read at the call site.
  const upstream: {
    baseUrl?: string;
    apiKey?: string;
    model: string;
    extraHeaders?: Record<string, string>;
    extraParams?: Record<string, unknown>;
    transport?: UpstreamTransport;
    maxTokens?: number;
    temperature?: number;
    topP?: number;
    reasoningEffort?: AssistantReasoningEffort;
    systemPrompt?: string;
  } =
    settings
      ? {
          baseUrl: settings.baseUrl,
          apiKey: decryptSecret(settings.encryptedApiKey),
          model: settings.model,
          ...(settings.extraHeaders ? { extraHeaders: settings.extraHeaders } : {}),
          ...(settings.systemPrompt?.trim() ? { systemPrompt: settings.systemPrompt.trim() } : {}),
          ...(settings.extraParams && Object.keys(settings.extraParams).length > 0
            ? { extraParams: settings.extraParams }
            : {}),
          // The caller's own model parameters. `!= null` so that a configured 0
          // — a legal temperature — is sent, and an unset one is not.
          ...(settings.maxOutputTokens != null ? { maxTokens: settings.maxOutputTokens } : {}),
          ...(settings.temperature != null ? { temperature: settings.temperature } : {}),
          ...(settings.topP != null ? { topP: settings.topP } : {}),
          ...(settings.reasoningEffort != null
            ? { reasoningEffort: settings.reasoningEffort }
            : {}),
          // Whether it thinks, which is a different parameter from how hard.
          // A user whose model can be switched off and cannot be switched off
          // through the assistant is a capability that does not exist, however
          // well the levels are spelled.
          ...(settings.thinkingType != null
            ? { thinkingType: settings.thinkingType }
            : {}),
        }
      : opts.inProcessUpstream
        ? {
            model: opts.inProcessUpstream.model,
            transport: opts.inProcessUpstream.transport,
            // Same parameters, same rules, on the account path — read from one
            // builder so a 0 survives here exactly as it does above.
            ...modelParamsForRequest(opts.modelParams ?? EMPTY_PARAMS),
            ...(opts.requestConfig?.systemPrompt?.trim()
              ? { systemPrompt: opts.requestConfig.systemPrompt.trim() }
              : {}),
            ...(opts.requestConfig?.extraParams &&
            Object.keys(opts.requestConfig.extraParams).length > 0
              ? { extraParams: opts.requestConfig.extraParams }
              : {}),
          }
        : { model: "" };
  const isAdmin = user.role === "admin";
  // `undefined` means on: callers that predate the toggle keep the old
  // behavior, and only an explicit false removes the tool.
  const webSearch = opts.webSearchEnabled !== false;
  const tools = toolDefinitions(isAdmin, { webSearch }, locale);
  /**
   * The turn's own clock, taken once.
   *
   * The tool context needs it, and so does the loop's wall-clock check further
   * down — two `Date.now()` calls would be two slightly different deadlines, and
   * a media tool bounded by the other one would cut a call the turn still allows.
   */
  const turnStartedAt = Date.now();
  const ctx: ToolContext = {
    user,
    ...(credential.kind === "key" ? { relayKey: credential.relayKey } : {}),
    ...(credential.kind === "account" ? { account: credential.account } : {}),
    ...(opts.assistantMedia?.length ? { assistantMedia: opts.assistantMedia } : {}),
    ...(opts.gatewayBase ? { gatewayBase: opts.gatewayBase } : {}),
    // So a tool can be told "use the picture the user just sent" instead of the
    // model having to paste a megabyte of base64 to name it.
    ...(opts.attachments?.length ? { attachments: opts.attachments } : {}),
    ...(opts.locale ? { locale: opts.locale } : {}),
    ...(opts.docPages ? { docPages: opts.docPages } : {}),
    webSearchEnabled: webSearch,
    ...(opts.webSearchDisabledReason ? { webSearchDisabledReason: opts.webSearchDisabledReason } : {}),
    ...(opts.webSearchLimit !== undefined ? { webSearchLimit: opts.webSearchLimit } : {}),
    /**
     * When this turn runs out of clock.
     *
     * A media tool waits for a vendor that may legitimately need ten minutes; a
     * fixed per-call timeout would be a second, smaller turn limit that nobody
     * declared (2026-11-13: the same 240s that the routes had).
     */
    turnDeadlineAt: turnStartedAt + MAX_TURN_MS,
    ...(signal ? { abortSignal: signal } : {}),
  };

  // The user's turn goes in first so it is persisted even if the upstream is
  // unreachable — losing the typed message would be the worse failure.
  const attachments = opts.attachments ?? [];
  await appendAssistantMessage({ threadId: thread.id, role: "user", content: message, attachments });
  if (await isThreadUntouched(thread.id)) {
    await renameAssistantThread(user.id, thread.id, message);
  }

  const history = await listAssistantMessages(thread.id);

  // Compress the cut before describing it to the model, so the window does not
  // simply begin halfway through a conversation. A summary the reader can see
  // is also a summary the model can reason over; a silent cut is neither.
  //
  // Read from `modelParams` as well as `settings`, because on the account path
  // the route deliberately passes no `settings` at all (`settings` is null when
  // the account credential is paying) and the window it declared arrives in
  // `modelParams` instead. Looking only at `settings` meant every account-mode
  // user fell through to `historyBudgetTokens`' fixed 24,000-token fallback —
  // a window barely twice what the system prompt and one turn already cost, so
  // long conversations were compressed almost immediately and every
  // compression cost an extra model call. The declared window was on the row
  // the whole time.
  const { kept, dropped } = fitToWindow(
    history,
    settings?.contextLength ?? opts.modelParams?.contextLength ?? null,
  );
  const summary =
    dropped.length > 0
      ? await summariseDropped({
          upstream: {
            model: upstream.model,
            ...(upstream.baseUrl ? { baseUrl: upstream.baseUrl } : {}),
            ...(upstream.apiKey ? { apiKey: upstream.apiKey } : {}),
            ...(upstream.extraHeaders ? { extraHeaders: upstream.extraHeaders } : {}),
            ...(upstream.extraParams ? { extraParams: upstream.extraParams } : {}),
            ...(upstream.transport ? { transport: upstream.transport } : {}),
          },
          dropped,
          ...(opts.locale ? { locale: opts.locale } : {}),
          ...(signal ? { signal } : {}),
        })
      : null;

  const messages: ChatMessage[] = [
    // The prompt is the reader's language, so the answer is too.
    {
      role: "system",
      content:
        systemPrompt(isAdmin, { webSearch }, opts.locale) +
        (upstream.systemPrompt ? `\n\n${upstream.systemPrompt}` : ""),
    },
    ...(summary
      ? [{ role: "system" as const, content: summaryHeader(opts.locale) + summary }]
      : []),
    ...(await toWireMessages(kept, user.id, opts.locale)),
  ];

  const pendingActions: string[] = [];
  let finalText = "";
  let usage: UpstreamTurn["usage"] = null;

  // What a stop is *for*, decided at the end of each round rather than guessed
  // at from a counter. Null means "keep going".
  let stopReason: string | null = null;
  let rounds = 0;
  const signatures: string[] = [];
  /** Set when a model calls the same thing until the turn is cut short. */
  let loopingTurn = false;
  /** Set the moment the model asks the user something. Ends the turn. */
  let askedQuestion: UserQuestion | undefined;
  let askedSecureKey: SecureKeyRequest | undefined;
  const startedAt = turnStartedAt;
  /**
   * The one ceiling on this turn, handed down to every call in it.
   *
   * Each model call used to carry its own two-minute timeout, which contradicted
   * the half-hour turn ceiling: the turn was allowed half an hour and no single
   * step of it was allowed more than two. The symptom was the worst shape a
   * timeout can take — the stream aborts part-way through a sentence, the partial
   * text is thrown away, and asking again starts the model thinking from the top
   * only to be cut off again. Long work could not be finished by continuing,
   * because continuing was the thing being cut off.
   *
   * So a call now inherits whatever is left of the turn. The deadline is
   * unchanged and still the only one; there is simply no second, smaller one
   * underneath it for a long job to collide with.
   */
  const remaining = () => MAX_TURN_MS - (Date.now() - startedAt);

  // One ceiling, and it is the wall clock. There used to be three — a round
  // count, a limit on identical calls in a row, and this — and the two
  // counters were the ones firing: a real job re-reads the same configuration
  // after every write and re-reads the same page after every edit, so both
  // guards kept reporting a model that was doing exactly the right thing as
  // stuck. Both are gone. What a model does with thirty minutes is a different
  // question from whether it is allowed the thirty minutes, and only the second
  // one is a limit.
  for (let round = 0; ; round++) {
    rounds = round + 1;
    let turn: UpstreamTurn;
    try {
      turn = await callAssistantModel({
        model: upstream.model,
        // From the settings, so a configured parameter is one the request
        // actually carries. `null` means "not configured" and is left off.
        ...(upstream.maxTokens != null ? { maxTokens: upstream.maxTokens } : {}),
        ...(upstream.temperature != null ? { temperature: upstream.temperature } : {}),
        ...(upstream.topP != null ? { topP: upstream.topP } : {}),
        ...(upstream.reasoningEffort != null ? { reasoningEffort: upstream.reasoningEffort } : {}),
        ...(upstream.baseUrl ? { baseUrl: upstream.baseUrl } : {}),
        ...(upstream.apiKey ? { apiKey: upstream.apiKey } : {}),
        ...(upstream.extraHeaders ? { extraHeaders: upstream.extraHeaders } : {}),
        ...(upstream.extraParams ? { extraParams: upstream.extraParams } : {}),
        ...(upstream.transport ? { transport: upstream.transport } : {}),
        messages,
        tools,
        signal,
        // At least a minute even if the turn is nearly spent, so a call that is
        // milliseconds from the deadline is not aborted before it can reply —
        // which is the turn ceiling's job to report, not this one's.
        timeoutMs: Math.max(remaining(), 60_000),
        onText: (delta) => emit({ type: "delta", text: delta }),
        onReasoning: (delta) => emit({ type: "reasoning", text: delta }),
      });
    } catch (err) {
      // In the reader's language: this one is shown on screen, not read by the
      // model.
      const locale = opts.locale ?? DEFAULT_LOCALE;
      const message_ =
        err instanceof UpstreamError
          ? translate(locale, "assistant.message.upstreamFailed", {
              status: err.status,
              message: err.message,
            })
          : translate(locale, "assistant.message.callFailed", {
              message: err instanceof Error ? err.message : String(err),
            });
      emit({ type: "error", text: message_ });
      return;
    }

    usage = turn.usage ?? usage;
    finalText = turn.content;

    // Persist the assistant turn together with any tool calls it made, so the
    // next request can replay the exact protocol the model produced. The tool
    // calls are redacted on the way in: a key-shaped argument has no business
    // outliving the request, and this row is replayed on every later turn.
    await appendAssistantMessage({
      threadId: thread.id,
      role: "assistant",
      content: turn.content,
      // Kept with the turn, not derived from it afterwards. It arrives as its
      // own deltas on most models and is unwrapped out of the answer on the one
      // that inlines it, so by the time the text is a finished string there is
      // nothing left in it to recover the reasoning from.
      reasoning: turn.reasoning || null,
      toolCalls: redactToolCalls(turn.toolCalls),
    });

    if (turn.toolCalls.length === 0) {
      if (round > 0 && !turn.content.trim()) {
        emit({ type: "error", text: translate(locale, "assistant.message.emptyAnswer") });
      }
      emit({ type: "done", data: { rounds: round + 1, usage, pendingActions } });
      return;
    }

    messages.push({
      role: "assistant",
      content: turn.content,
      /**
       * The wire shape, spelled out rather than spread.
       *
       * `turn.toolCalls` carries our own `invalidArguments` marker, and a vendor
       * that validates the assistant turn strictly has no reason to accept a
       * field it has never heard of. Only the protocol's three fields go out.
       */
      tool_calls: turn.toolCalls.map((call) => ({
        id: call.id,
        type: "function" as const,
        function: { name: call.function.name, arguments: call.function.arguments },
      })),
    });

    for (const call of turn.toolCalls) {
      signatures.push(callSignature(call.function.name, call.function.arguments));

      /**
       * Stop a model that has stopped making progress.
       *
       * `repeatedCall` existed for this and was never called: it was exported,
       * unit-tested directly, and nothing in the turn loop consulted it. The
       * only ceiling on a turn was the 30-minute wall clock, which is a bound on
       * time and not on *work* — so a model that keeps asking for the same thing
       * gets asked, over and over, for half an hour, and each of those calls
       * writes a row. Not hypothetical: a test whose stubbed upstream always
       * answers with the same tool call did exactly this, and ran the heap out
       * before the clock noticed.
       *
       * The threshold is three identical calls in a row, which is past the
       * "read a provider, then act on it" pattern that two would allow.
       */
      const looping = repeatedCall(signatures);
      if (looping) {
        stopReason = translate(locale, "assistant.message.loopStopped", {
          count: MAX_IDENTICAL_CALLS,
          tool: toolNameOf(looping),
        });
        // Labelled, because the `break` here is inside the per-call loop and
        // would only have left that one. The turn ends below, outside it.
        loopingTurn = true;
        break;
      }

      emit({ type: "tool", toolName: call.function.name, text: call.function.arguments });

      let resultText: string;
      if (call.invalidArguments) {
        /**
         * The model wrote arguments that are not JSON, so there is nothing to
         * execute. `client.ts` has already replaced them with `{}` on the wire
         * (a vendor rejects the whole turn on malformed arguments, which is how
         * this used to surface as a 502), and running the tool against invented
         * parameters would act on something nobody asked for.
         *
         * Telling the model is the repair: it is the only party that knows what
         * it meant, and it now gets the failure as a tool result instead of the
         * turn dying before it is read.
         */
        resultText = `${TOOL_FAILURE_PREFIX}${translate(locale, "assistant.message.invalidToolArguments", {
          tool: call.function.name,
        })}`;
      } else {
        try {
          const result = await executeTool(call.function.name, call.function.arguments, ctx);
          resultText = result.content;
          if (result.ok) {
            const actionId = (result.content.match(/"actionId":\s*"([^"]+)"/) ?? [])[1];
            if (actionId) pendingActions.push(actionId);
          }

          // Media the tool produced is stored here and referenced by a short
          // first-party URL, so the model is handed a link it can cite and the
          // reader gets something playable. Both the payload and the upstream's
          // own long-lived CDN link stay out of the transcript on purpose.
          if (result.artifacts?.length) {
            const refs = await storeArtifacts({
              userId: user.id,
              threadId: thread.id,
              artifacts: result.artifacts,
            });
            resultText = withArtifactRefs(resultText, refs);
            emit({ type: "artifact", artifacts: refs });
          }

          /**
           * A question ends the turn, whatever came before or comes next.
           *
           * The alternative — carrying on — is the thing worth refusing: nothing
           * can arrive in the middle of a stream, so a turn that asked and then
           * kept going would be the model deciding its own answer and reporting it
           * as the user's. Ending here also means the question is the last thing
           * on screen, which is where a person looks when they come back to it.
           */
          if (result.askedUser) {
            emit({ type: "question", question: result.askedUser, toolName: call.function.name });
            askedQuestion = result.askedUser;
          }
          if (result.askedSecureKey) {
            emit({ type: "secureKey", secureKey: result.askedSecureKey });
            askedSecureKey = result.askedSecureKey;
          }
        } catch (err) {
          // A tool that throws is a fact the model can reason about, not a reason
          // to end the conversation.
          resultText = `${TOOL_FAILURE_PREFIX}${err instanceof Error ? err.message : String(err)}`;
        }
      }

      if (resultText.length > MAX_TOOL_RESULT_CHARS) {
        // Keep the transcript bounded: a user list or a model catalogue can be
        // enormous, and replaying it verbatim on every later turn is what blows
        // the context.
        //
        // The size has to be big enough for the *legitimate* payloads, though,
        // because a truncation lands wherever it lands rather than at a
        // boundary. At 8000 this clipped the media-spec listing in the middle
        // of a video spec's `async.poll`, so the model copied a spec with no
        // `statusMap` and the approval rejected it — a result that looked
        // complete and was not.
        resultText = `${resultText.slice(0, MAX_TOOL_RESULT_CHARS)}\n${translate(locale, "assistant.message.truncated")}`;
      }

      await appendAssistantMessage({
        threadId: thread.id,
        role: "tool",
        content: resultText,
        toolCallId: call.id,
        toolName: call.function.name,
      });
      messages.push({ role: "tool", content: resultText, tool_call_id: call.id });
    }

    /**
     * The turn ends where the question was asked.
     *
     * Checked after the tool result is persisted, so the next turn can see both
     * the question and the fact that it went unanswered — a thread whose last
     * tool row says "已向用户提问" is the thread that knows to wait rather than
     * to propose.
     */
    if (askedQuestion || askedSecureKey) break;

    // The one remaining ceiling. Checked here rather than around the call so a
    // model gets to see the result of the round it just finished.
    if (loopingTurn) break;
    if (Date.now() - startedAt > MAX_TURN_MS) {
      stopReason = translate(locale, "assistant.message.turnTooLong", {
      minutes: Math.round(MAX_TURN_MS / 60000),
    });
      break;
    }
  }

  if (askedQuestion || askedSecureKey) {
    // Not an error. The turn ended the way it was supposed to — it asked and is
    // waiting — and painting that red is how a refusal becomes indistinguishable
    // from a failure. The `question` / `secureKey` event above already carries
    // the thing the reader has to act on.
    emit({ type: "done", data: { rounds, usage, pendingActions, awaitingAnswer: true } });
    void finalText;
    return;
  }

  if (!stopReason) {
    // Only reachable if the loop broke for a reason neither the time check nor
    // the repeat check set. Said so rather than inventing a cause.
    stopReason = translate(locale, "assistant.message.turnEnded");
  }
  emit({ type: "error", text: stopReason });
  emit({ type: "done", data: { rounds, usage, pendingActions, truncated: true } });
  void finalText;
}

/**
 * Image types worth sending to a vision model.
 *
 * Anything else is named to the model in text instead. A user who attaches a
 * PDF or an audio clip should be told it arrived and that it could not be
 * looked at — not handed a conversation where the model is looking at nothing
 * and does not know why.
 */
const MODEL_VIEWABLE = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

/**
 * A whole turn's worth of inline images.
 *
 * A phone screenshot is a few MB, and a turn replays its whole history, so
 * without a ceiling one message with four photos makes every later request
 * enormous. Past it the oldest picture is dropped and the omission is stated,
 * because a model reasoning confidently about a conversation it is no longer
 * being sent is worse than a shorter one.
 */
const MAX_INLINE_BYTES = 16 * 1024 * 1024;

/**
 * How much of one text document is inlined into the prompt.
 *
 * A 25 MB attachment is a legitimate upload but not a legitimate prompt: the
 * model would spend the whole context window on one file and every later turn
 * would replay it. The head is kept and the cut is stated in the text.
 */
const MAX_DOCUMENT_CHARS = 100_000;

/**
 * Stored rows → wire messages, with a user turn's attachments inlined.
 *
 * The image travels as a data URL rather than as our artefact URL. The upstream
 * is the user's own provider: it has no session here, and `/api/assistant/
 * artifacts/:id` is owner-scoped, so a URL would come back 401 to a model that
 * had done nothing wrong. The bytes are read back per turn and never written
 * into the stored transcript.
 */
/**
 * The history as the model receives it — tool turns included.
 *
 * It used to drop both halves of every tool exchange: the `tool` rows, and the
 * `assistant` rows that made the calls. That was there to avoid sending a
 * `tool_call` with no result, which upstreams do reject — but the fix was a
 * sledgehammer that deleted the model's own work from its memory. A
 * conversation replayed that way reads as though the model only ever talked: it
 * cannot see what it looked up, what it found, or that it had found it. Vendors
 * say so outright — MiniMax's OpenAI-compatible notes require the *complete*
 * assistant message, tool calls included, in the history for the chain of
 * thought to survive a multi-turn tool conversation.
 *
 * So they are replayed, and the pairing is repaired rather than avoided: an
 * assistant call whose results are not in the window goes, and a result whose
 * call is not in the window goes. Both halves or neither, which is what the
 * protocol actually requires.
 *
 * Exported so the guard can call it: this is the one function whose whole job
 * is "what does the model see", and reading it off the source would only prove
 * that the source says so.
 */
export async function toWireMessages(
  rows: Awaited<ReturnType<typeof listAssistantMessages>>,
  userId: string,
  locale?: Locale,
): Promise<ChatMessage[]> {
  // Pass one: everything, tool turns included.
  const withTools: ChatMessage[] = [];
  for (const row of rows) {
    if (row.role === "tool") {
      withTools.push({
        role: "tool",
        content: row.content,
        ...(row.toolCallId ? { tool_call_id: row.toolCallId } : {}),
      });
      continue;
    }
    if (row.role === "assistant" && row.toolCalls.length > 0) {
      withTools.push({
        role: "assistant",
        content: row.content,
        // The thinking goes back with the turn it belongs to. It was kept in
        // the transcript all along (`assistant_messages.reasoning`) and shown
        // on screen; what it was not is *sent* — so the model read its own
        // history as if it had never thought about any of it. MiniMax puts the
        // thinking in `content` (inside `<think>` tags) and DeepSeek and the
        // other OpenAI-compatible vendors put it in `reasoning_content`; both
        // read it from either place.
        ...(row.reasoning ? { reasoning_content: row.reasoning } : {}),
        tool_calls: row.toolCalls.map((c) => ({
          id: c.id,
          type: "function" as const,
          /**
           * Normalised on the way out as well as on the way in.
           *
           * Rows written before `tool-arguments.ts` existed can hold arguments
           * that never parsed — from a model that emitted a truncated call, or
           * from the old regex redaction eating a quote. Replaying one of those
           * makes the vendor reject the *whole* request with
           * `arguments must be valid JSON`, which is a conversation that can
           * never be continued again. `{}` keeps it alive; the tool result in the
           * transcript is what told the model at the time.
           */
          function: {
            name: c.function.name,
            arguments: normalizeToolArguments(c.function.arguments).arguments,
          },
        })),
      });
      continue;
    }
    withTools.push(
      row.attachments.length
        ? { role: row.role, content: await withAttachments(row, userId, locale) }
        : {
            role: row.role,
            content: row.content,
            // Same reasoning, on the turns that answered without a tool call:
            // an interleaved-thinking model needs it there too.
            ...(row.role === "assistant" && row.reasoning
              ? { reasoning_content: row.reasoning }
              : {}),
          },
    );
  }

  // Pass two: the pairs. A call needs its result; a result needs its call.
  const answered = new Set<string>();
  for (const m of withTools) {
    if (m.role === "tool" && m.tool_call_id) answered.add(m.tool_call_id);
  }
  const called = new Set<string>();
  for (const m of withTools) {
    for (const c of m.tool_calls ?? []) called.add(c.id);
  }
  return withTools.filter((m) => {
    if (m.role === "tool") return Boolean(m.tool_call_id) && called.has(m.tool_call_id!);
    if (m.tool_calls && m.tool_calls.length > 0) return m.tool_calls.every((c) => answered.has(c.id));
    return true;
  });
}

/** One user turn, as the model receives it. Exported shape: text, then images. */
async function withAttachments(
  row: { content: string; attachments: MessageAttachment[] },
  userId: string,
  locale?: Locale,
): Promise<ContentPart[]> {
  const parts: ContentPart[] = [];
  const notes: string[] = [];
  const documents: string[] = [];
  let budget = MAX_INLINE_BYTES;

  for (const attachment of row.attachments) {
    if (attachment.kind === "document") {
      const artifact = await getAssistantArtifact(attachment.id, userId);
      if (!artifact?.bytes) {
        notes.push(
          translate(locale ?? DEFAULT_LOCALE, "assistant.message.attachmentUnreadable", {
            name: attachment.name,
          }),
        );
        continue;
      }
      const decoded = new TextDecoder("utf-8").decode(artifact.bytes).replace(/\0/g, "");
      const clipped =
        decoded.length > MAX_DOCUMENT_CHARS
          ? `${decoded.slice(0, MAX_DOCUMENT_CHARS)}\n${translate(locale ?? DEFAULT_LOCALE, "assistant.message.truncated")}`
          : decoded;
      documents.push(
        translate(locale ?? DEFAULT_LOCALE, "assistant.message.documentBlock", {
          name: attachment.name,
          type: attachment.contentType,
          text: clipped,
        }),
      );
      continue;
    }
    if (attachment.kind !== "image" || !MODEL_VIEWABLE.has(attachment.contentType)) {
      notes.push(
        translate(locale ?? DEFAULT_LOCALE, "assistant.message.attachmentNote", {
          name: attachment.name,
          type: attachment.contentType,
          kind: translate(
            locale ?? DEFAULT_LOCALE,
            attachment.kind === "image"
              ? "assistant.artifact.kindImage"
              : attachment.kind === "audio"
                ? "assistant.artifact.kindAudio"
                : "assistant.artifact.kindVideo",
          ),
        }),
      );
      continue;
    }
    const artifact = await getAssistantArtifact(attachment.id, userId);
    if (!artifact?.bytes) {
      notes.push(
        translate(locale ?? DEFAULT_LOCALE, "assistant.message.attachmentUnreadable", {
          name: attachment.name,
        }),
      );
      continue;
    }
    const prepared = await prepareImageForModel(artifact.bytes, attachment.contentType);
    const size = prepared.bytes.byteLength;
    if (size > budget) {
      notes.push(
        translate(locale ?? DEFAULT_LOCALE, "assistant.message.attachmentTooLarge", {
          name: attachment.name,
        }),
      );
      continue;
    }
    budget -= size;
    parts.push({
      type: "image_url",
      image_url: {
        url: `data:${prepared.contentType};base64,${Buffer.from(prepared.bytes).toString("base64")}`,
      },
    });
  }

  const text = [
    row.content || translate(locale ?? DEFAULT_LOCALE, "assistant.message.attachmentOnly"),
    ...notes,
    ...documents,
  ].join("\n");
  parts.unshift({ type: "text", text });
  return parts;
}
export { touchAssistantThread };
