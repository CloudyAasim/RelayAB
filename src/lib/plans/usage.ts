/**
 * src/lib/plans/usage.ts
 *
 * Plan usage: what the vendor said the request cost, recorded per plan key.
 *
 * A plan call is not billed by this relay — the subscription is paid upstream —
 * so these rows carry `creditsUsed: 0`. They exist so the plan page can answer
 * "how much did this plan actually serve", and so an administrator can compare
 * plans without either number being confused with the relay's own credits.
 *
 * The numbers come only from the upstream's own `usage` field: a response that
 * does not carry one records nothing rather than an estimate, because an
 * estimate would be this relay's guess about someone else's billing.
 */
import type { ApiKey } from "@/lib/db/types";
import { listUsageBuckets, recordUsage } from "@/lib/db/usage";
import { extractCacheBuckets } from "@/lib/quota/rates";
import { ssePassthrough } from "@/lib/proxy/stream-tap";
import type { Plan } from "./types";

/** The `providerId` a plan's usage rows carry, so they cannot be mistaken for a model provider. */
export function planProviderId(planId: string): string {
  return `plan:${planId}`;
}

export interface PlanUsageTokens {
  promptTokens: number;
  completionTokens: number;
  cachedPromptTokens?: number;
  cacheWriteTokens?: number;
}

function count(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.trunc(value))
    : undefined;
}

/**
 * Anthropic and OpenAI both put counts under `usage`; the field names differ
 * (`input_tokens` / `prompt_tokens`, and the same split for output).
 */
export function usageFromJson(body: unknown): PlanUsageTokens | null {
  const usage = (body as { usage?: Record<string, unknown> } | null)?.usage;
  if (!usage || typeof usage !== "object") return null;

  const prompt = count(usage.input_tokens) ?? count(usage.prompt_tokens);
  const completion = count(usage.output_tokens) ?? count(usage.completion_tokens);
  if (prompt === undefined && completion === undefined) return null;

  const cache = extractCacheBuckets(usage);
  return {
    promptTokens: prompt ?? 0,
    completionTokens: completion ?? 0,
    ...(cache.reported ? { cachedPromptTokens: cache.read, cacheWriteTokens: cache.write } : {}),
  };
}

/**
 * Reads usage out of an SSE stream as it passes by.
 *
 * Anthropic reports input on `message_start` and output on `message_delta`;
 * OpenAI-compatible streams report both in a final chunk (when the client asked
 * for it). Both are accepted, and anything unparseable is ignored — a malformed
 * frame must not turn a working stream into an error.
 */
export function createSseUsageCollector(): {
  consumeLine: (line: string) => void;
  end: () => void;
  result: () => PlanUsageTokens | null;
} {
  let prompt: number | undefined;
  let completion: number | undefined;
  let cache: ReturnType<typeof extractCacheBuckets> | null = null;
  let eventType = "";
  let dataBuf = "";

  const absorb = (usage: Record<string, unknown> | undefined): void => {
    if (!usage) return;
    prompt = count(usage.input_tokens) ?? count(usage.prompt_tokens) ?? prompt;
    completion = count(usage.output_tokens) ?? count(usage.completion_tokens) ?? completion;
    const buckets = extractCacheBuckets(usage);
    if (buckets.reported) cache = buckets;
  };

  const handleEvent = (): void => {
    if (!dataBuf) {
      eventType = "";
      return;
    }
    try {
      const parsed = JSON.parse(dataBuf) as {
        usage?: Record<string, unknown>;
        message?: { usage?: Record<string, unknown> };
      };
      // `message_start` nests usage under the message; deltas put it at the top.
      absorb(parsed.usage ?? parsed.message?.usage);
    } catch {
      /* not JSON (e.g. [DONE]); nothing to read */
    }
    eventType = "";
    dataBuf = "";
  };

  const consumeLine = (line: string): void => {
    if (line.startsWith("event:")) {
      eventType = line.slice(6).trim();
      return;
    }
    if (line.startsWith("data:")) {
      dataBuf += (dataBuf ? "\n" : "") + line.slice(5).trim();
      return;
    }
    // A CRLF (or bare CR) frame separator arrives as a line whose only content
    // is whitespace; treating only "" as the separator merged every event into
    // one unparseable buffer and recorded nothing.
    if (line.trim() === "") handleEvent();
  };

  return {
    consumeLine,
    // A trailing event whose blank-line separator never arrived still counts.
    end: () => {
      if (dataBuf) handleEvent();
    },
    result: () => {
      if (prompt === undefined && completion === undefined) return null;
      return {
        promptTokens: prompt ?? 0,
        completionTokens: completion ?? 0,
        ...(cache ? { cachedPromptTokens: cache.read, cacheWriteTokens: cache.write } : {}),
      };
    },
  };
}

export interface RecordPlanUsageArgs {
  key: ApiKey;
  plan: Plan;
  model: string;
  tokens: PlanUsageTokens;
}

/**
 * Write one plan usage row.
 *
 * `creditsUsed` is 0 and stays 0: the relay does not meter a subscription, and
 * a plan row that claimed credits would silently enter every relay total.
 */
export async function recordPlanUsage(args: RecordPlanUsageArgs): Promise<void> {
  const { key, plan, tokens } = args;
  const model = args.model || "unknown";
  await recordUsage({
    apiKeyId: key.id,
    userId: key.userId,
    providerId: planProviderId(plan.id),
    model,
    upstreamModel: model,
    promptTokens: tokens.promptTokens,
    completionTokens: tokens.completionTokens,
    creditsUsed: 0,
    ...(tokens.cachedPromptTokens !== undefined
      ? { cachedPromptTokens: tokens.cachedPromptTokens }
      : {}),
    ...(tokens.cacheWriteTokens !== undefined ? { cacheWriteTokens: tokens.cacheWriteTokens } : {}),
    status: "success",
  });
}

export interface PlanUsageSummary {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  requests: number;
}

/**
 * Sum a plan's buckets from `fromIso` (or all retained buckets) onward.
 *
 * Buckets, not log rows: the log is capped per key, so summing it would report
 * a busy plan as having used less than a quiet one whose rows are less old.
 */
export async function sumPlanUsage(
  keyIds: readonly string[],
  opts: { fromIso?: string; toIso?: string } = {},
): Promise<PlanUsageSummary> {
  const rows = await listUsageBuckets(keyIds, {
    ...(opts.fromIso ? { fromIso: opts.fromIso } : {}),
    ...(opts.toIso ? { toIso: opts.toIso } : {}),
  });
  let promptTokens = 0;
  let completionTokens = 0;
  let requests = 0;
  for (const row of rows) {
    promptTokens += row.promptTokens;
    completionTokens += row.completionTokens;
    requests += row.requests;
  }
  return {
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    requests,
  };
}
