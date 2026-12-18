/**
 * src/lib/plans/quota.ts
 *
 * Read a plan's remaining allowance from the vendor.
 *
 * ## Why this is vendor-shaped rather than generic
 *
 * The gateway forwards plans verbatim and deliberately knows nothing about
 * their models or prices. Quota is the one question it has to answer in its own
 * UI, because "how much is left" is what a user opens the plans page for, and
 * forwarding an endpoint does not render a number.
 *
 * Only MiniMax is supported, through `GET /v1/token_plan/remains`, which answers
 * with one `model_remains[]` row per model group.
 *
 * ## `status` decides, not the percentage
 *
 * A model the plan does not include is still returned — as `0/0` with
 * `current_*_remaining_percent: 100`. Rendering that percentage is how a
 * MPlan Plus came to advertise 100% video quota while every video call was
 * rejected with "usage limit exceeded". `current_interval_status` /
 * `current_weekly_status` are the discriminator: `1` is an ordinary window,
 * `3` means "not in this plan" (the same meaning the vendor's own CLI fix
 * adopted in MiniMax-AI/cli#174). A `total == 0` heuristic would not do: a
 * time-based plan legitimately reports `0/0` on models it *does* include.
 *
 * ## Tolerant on purpose
 *
 * The field set has already changed twice. Count plans report
 * `current_interval_usage_count` / `current_interval_total_count` — and despite
 * the name, `usage_count` is what is *left*, not what was consumed — while
 * time plans report percentages and leave the counts at 0. Every known field is
 * optional, and a body matching none of them degrades to `unparsed` so the page
 * can show the JSON rather than an empty box that reads as "no quota left".
 */
import { decryptSecret } from "@/lib/crypto/secrets";
import { planRequestHeaders, resolvePlanTarget, type PlanTarget } from "./proxy";
import { defaultUpstream, isLocalPlan, upstreamsOf, type Plan, type PlanUpstream } from "./types";

/** `current_*_status` value meaning "this plan does not include the model". */
export const PLAN_STATUS_NOT_INCLUDED = 3;

/** One `model_remains` entry, normalised across the field sets seen so far. */
export interface PlanQuotaWindow {
  /** The vendor's model group, e.g. `general`, `video`. */
  model: string;
  /**
   * Whether each window is part of this plan at all. `false` means the model is
   * excluded and its percentage must not be shown; `undefined` means the vendor
   * did not say, in which case the percentage is all there is.
   */
  intervalIncluded?: boolean;
  weeklyIncluded?: boolean;
  /** Percent of the current 5-hour window still available, 0–100. */
  intervalPercent?: number;
  /** Percent of the current week still available, 0–100. */
  weeklyPercent?: number;
  /**
   * Remaining / total units for count-based plans. Despite the vendor's field
   * name, `*_usage_count` is the remainder.
   */
  intervalRemaining?: number;
  intervalTotal?: number;
  weeklyRemaining?: number;
  weeklyTotal?: number;
  /** When the current window rolls over, ISO, when the vendor said. */
  intervalResetsAt?: string;
  weeklyResetsAt?: string;
}

export interface PlanQuota {
  ok: boolean;
  /** HTTP status, or 0 when the request itself failed. */
  status: number;
  latencyMs: number;
  /** The path that was read, for the page to name it. */
  path: string;
  windows: PlanQuotaWindow[];
  /**
   * The vendor answered 2xx with a body this module does not recognise, or with
   * something that is not JSON at all. The page shows `rawBody` instead of
   * pretending the quota is zero.
   */
  unparsed: boolean;
  /** The response body as text, truncated. Only filled when `unparsed`. */
  rawBody?: string;
  /** A human-readable reason when `ok` is false. */
  error?: string;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function iso(v: unknown): string | undefined {
  if (typeof v === "string") {
    const ms = Date.parse(v);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
    return undefined;
  }
  if (typeof v === "number" && Number.isFinite(v)) {
    // Seconds and milliseconds are both plausible; anything below 1e12 is a
    // second-count timestamp by any reasonable reading of "now".
    const ms = v < 1e12 ? v * 1000 : v;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d.toISOString() : undefined;
  }
  return undefined;
}

/**
 * Map a `current_*_status` value onto whether the window counts.
 *
 * Only `3` is known to mean "excluded"; every other value the vendor has been
 * seen to send (`1`) is an ordinary window. An absent value is `undefined` so
 * the caller knows the vendor said nothing rather than said "included".
 */
function includedFromStatus(v: unknown): boolean | undefined {
  const status = num(v);
  if (status === undefined) return undefined;
  return status !== PLAN_STATUS_NOT_INCLUDED;
}

/**
 * Pull the windows out of MiniMax's `/v1/token_plan/remains` body.
 *
 * Returns `null` when the shape is not the one this module knows, so the caller
 * can tell "no quota information" apart from "no quota".
 */
export function parseMiniMaxRemains(body: unknown): PlanQuotaWindow[] | null {
  if (typeof body !== "object" || body === null) return null;
  const rows = (body as Record<string, unknown>).model_remains;
  if (!Array.isArray(rows)) return null;

  const windows: PlanQuotaWindow[] = [];
  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    const r = row as Record<string, unknown>;
    const model = typeof r.model_name === "string" ? r.model_name : "";
    if (!model) continue;
    windows.push({
      model,
      intervalIncluded: includedFromStatus(r.current_interval_status),
      weeklyIncluded: includedFromStatus(r.current_weekly_status),
      intervalPercent: num(r.current_interval_remaining_percent),
      weeklyPercent: num(r.current_weekly_remaining_percent),
      intervalRemaining: num(r.current_interval_usage_count),
      intervalTotal: num(r.current_interval_total_count),
      weeklyRemaining: num(r.current_weekly_usage_count),
      weeklyTotal: num(r.current_weekly_total_count),
      intervalResetsAt: iso(r.end_time),
      weeklyResetsAt: iso(r.weekly_end_time),
    });
  }
  return windows;
}

/**
 * Read the plan's remaining quota.
 *
 * A server-side probe has no inbound Host to route on, so it asks the plan's
 * catch-all upstream (or its first) unless the caller names one — the plans
 * dashboard shows one number per plan, not one per address.
 *
 * Never throws: a plan page is not the place to surface a stack trace, and the
 * answer "the vendor could not be reached" is itself worth showing.
 */
export async function readPlanQuota(
  plan: Plan,
  /** Which upstream to probe; defaults to the catch-all (or the first). */
  upstream?: PlanUpstream,
): Promise<PlanQuota> {
  // A local plan has no vendor account and no upstream address to ask; its
  // traffic is served by this deployment's providers, whose balances are not
  // this plan's quota. Answer "nothing to read" without a fetch rather than
  // asking an empty address and reporting a transport error.
  if (isLocalPlan(plan)) {
    return { ok: true, status: 200, latencyMs: 0, path: "", windows: [], unparsed: false };
  }
  const chosen = upstream ?? defaultUpstream(upstreamsOf(plan));
  const probePath = (chosen?.probePath || plan.probePath || "/v1/token_plan/remains").trim();

  let target: PlanTarget;
  try {
    target = resolvePlanTarget({
      plan,
      suffix: probePath.startsWith("/") ? probePath : `/${probePath}`,
      search: new URLSearchParams(),
      host: chosen?.host,
    });
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: 0,
      path: probePath,
      windows: [],
      unparsed: false,
      error: err instanceof Error ? err.message : "invalid baseUrl",
    };
  }

  const startedAt = Date.now();
  let res: Response;
  try {
    res = await fetch(target.url.toString(), {
      method: "GET",
      // The same header policy the live proxy uses, so "quota works but calls
      // 401" (or the reverse) cannot happen for a header reason.
      headers: planRequestHeaders({
        plan,
        incoming: new Headers({ accept: "application/json" }),
        target: target.url,
      }),
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - startedAt,
      path: probePath,
      windows: [],
      unparsed: false,
      error: err instanceof Error ? err.message : "upstream request failed",
    };
  }
  const latencyMs = Date.now() - startedAt;

  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON — fall through to the raw body.
  }

  const windows = parseMiniMaxRemains(parsed);
  if (!res.ok || windows === null) {
    return {
      ok: res.ok,
      status: res.status,
      latencyMs,
      path: probePath,
      windows: [],
      unparsed: res.ok,
      rawBody: text.slice(0, 2000),
      ...(res.ok
        ? {}
        : { error: text.slice(0, 500) || `Upstream returned HTTP ${res.status}` }),
    };
  }

  return { ok: true, status: res.status, latencyMs, path: probePath, windows, unparsed: false };
}

/** The plan's credential, for callers that need it directly. */
export function planCredential(plan: Plan): string {
  return decryptSecret(plan.encryptedApiKey);
}
