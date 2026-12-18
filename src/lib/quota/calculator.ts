/**
 * src/lib/quota/calculator.ts
 *
 * Quota decision helpers used by the proxy layer.
 *
 * The full request flow is:
 *   1. Authenticate the API key (lib/auth/apikey.ts).
 *   2. Decide if the request would be rejected by quota (shouldReject).
 *   3. Forward to upstream provider.
 *   4. Compute 积分 consumed from the response.
 *   5. Bump the OWNER's quotaUsed (lib/db/users.ts).
 *   6. Record a usage log (lib/db/usage.ts).
 *
 * This module owns step 2 and the small helpers around step 4.
 */
import type { ApiKey, UsageLog, User } from "../db/types";

// ---------------------------------------------------------------------------
// Pre-flight quota check
// ---------------------------------------------------------------------------

/**
 * Decide whether a request should be rejected before forwarding.
 *
 * Note: this only rejects when quotaUsed has already exceeded quotaLimit.
 * In `credits` mode this is the *previous* usage. The new request's usage is
 * unknown until we get one back, so we allow the request to proceed; if
 * the response makes quotaUsed cross the limit, the caller may decide
 * to disable the key (handled in v2 — for now we just record).
 *
 * The other reasons (disabled, expired) are already enforced in
 * `lib/auth/apikey.ts`. This function only adds a defensive double-check.
 */
export function shouldRejectBeforeRequest(
  user: Pick<User, "quotaType" | "quotaLimit" | "quotaUsed">,
  apiKey?: Pick<ApiKey, "planId">,
): false | {
  reason: "quota_exceeded_credits" | "quota_exceeded_tokens";
} {
  // Plan keys never draw on the relay pool — the plan is what pays for the
  // call — so an exhausted relay balance must not lock the account out of it.
  // The same rule `checkKeyStatus` applies.
  if (apiKey?.planId) return false;
  if (user.quotaType === "credits" && user.quotaUsed >= user.quotaLimit) {
    return { reason: "quota_exceeded_credits" };
  }
  if (user.quotaType === "tokens" && user.quotaUsed >= user.quotaLimit) {
    return { reason: "quota_exceeded_tokens" };
  }
  return false;
}

/**
 * Decide whether the *response* should be recorded as over-quota.
 * Used after a successful request to mark the key for auto-disable.
 *
 * Auto-disable behavior is configurable per quota engine. We default
 * to "record only; let admin decide" because disabling on the first
 * over-quota request can surprise users mid-conversation.
 */
export function isOverQuotaAfterRequest(args: {
  user: Pick<User, "quotaLimit">;
  newQuotaUsed: number;
}): boolean {
  return args.newQuotaUsed > args.user.quotaLimit;
}

// ---------------------------------------------------------------------------
// Usage → quota delta
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Aggregation helpers
// ---------------------------------------------------------------------------

/**
 * Group a list of UsageLog records by YYYY-MM-DD in the user's local
 * timezone (or UTC if no timezone provided). Used by the admin
 * "usage by day" endpoint.
 */
export function aggregateByDay(
  logs: UsageLog[],
  tzOffsetMinutes = 0,
): Array<{ day: string; promptTokens: number; completionTokens: number; creditsUsed: number; requests: number }> {
  const buckets = new Map<string, {
    promptTokens: number;
    completionTokens: number;
    creditsUsed: number;
    requests: number;
  }>();

  for (const log of logs) {
    if (log.status !== "success") continue;
    const day = isoDateInTz(log.createdAt, tzOffsetMinutes);
    const cur = buckets.get(day) ?? {
      promptTokens: 0,
      completionTokens: 0,
      creditsUsed: 0,
      requests: 0,
    };
    cur.promptTokens += log.promptTokens;
    cur.completionTokens += log.completionTokens;
    cur.creditsUsed += log.creditsUsed;
    cur.requests += 1;
    buckets.set(day, cur);
  }

  return Array.from(buckets, ([day, v]) => ({ day, ...v })).sort((a, b) =>
    a.day.localeCompare(b.day),
  );
}

/**
 * Format an ISO timestamp as YYYY-MM-DD in a given timezone offset
 * (positive = east of UTC). Hours/Minutes/Seconds are floored.
 */
function isoDateInTz(iso: string, tzOffsetMinutes: number): string {
  const ms = Date.parse(iso) + tzOffsetMinutes * 60_000;
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

// ---------------------------------------------------------------------------
// Usage estimation
// ---------------------------------------------------------------------------

/**
 * Approximate token count for a piece of text. Mirrors the heuristic used by
 * the streaming estimation fallback (chars ÷ 4, rounded up) so that all token accounting in
 * the project uses the same coefficient. Used by the streaming proxy as a
 * fallback when the upstream never sends a usage frame.
 */
export function estimateTokensFromText(text: string | null | undefined): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}
