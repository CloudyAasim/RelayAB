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
 * Only MiniMax is supported. It publishes `GET /v1/token_plan/remains`, which
 * answers with `model_remains[]` — one entry per model group — carrying the
 * remaining share of the current 5-hour window and of the weekly window. Plans
 * of any other kind return `null` and the page shows the raw probe body the
 * admin already sees, rather than a guess.
 *
 * ## Tolerant on purpose
 *
 * The field set has already changed once in the vendor's own tooling (count
 * plans report `current_interval_usage_count` / `current_interval_total_count`,
 * which are *remaining*, not consumed; time plans report percentages and leave
 * the counts at 0). Rather than freeze one shape, every known field is optional
 * and a response that matches none of them degrades to `unparsed` — the page can
 * then show the JSON instead of an empty box that reads as "no quota left".
 */
import { decryptSecret } from "@/lib/crypto/secrets";
import { planRequestHeaders, resolvePlanTarget, type PlanTarget } from "./proxy";
import type { Plan } from "./types";
/** One `model_remains` entry, normalised across the field sets seen so far. */
export interface PlanQuotaWindow {
  /** The vendor's model group, e.g. `general`, `video`. */
  model: string;
  /** Percent of the current 5-hour window still available, 0–100. */
  intervalPercent?: number;
  /** Percent of the current week still available, 0–100. */
  weeklyPercent?: number;
  /** Remaining requests/counts in the current window, when the plan counts. */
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
 * Never throws: a plan page is not the place to surface a stack trace, and the
 * answer "the vendor could not be reached" is itself worth showing.
 */
export async function readPlanQuota(plan: Plan): Promise<PlanQuota> {
  const probePath = (plan.probePath || "/v1/token_plan/remains").trim();

  let target: PlanTarget;
  try {
    target = resolvePlanTarget({
      plan,
      suffix: probePath.startsWith("/") ? probePath : `/${probePath}`,
      search: new URLSearchParams(),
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
  let upstream: Response;
  try {
    upstream = await fetch(target.url.toString(), {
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

  const text = await upstream.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON — fall through to the raw body.
  }

  const windows = parseMiniMaxRemains(parsed);
  if (!upstream.ok || windows === null) {
    return {
      ok: upstream.ok,
      status: upstream.status,
      latencyMs,
      path: probePath,
      windows: [],
      unparsed: upstream.ok,
      rawBody: text.slice(0, 2000),
      ...(upstream.ok
        ? {}
        : { error: text.slice(0, 500) || `Upstream returned HTTP ${upstream.status}` }),
    };
  }

  return { ok: true, status: upstream.status, latencyMs, path: probePath, windows, unparsed: false };
}
/** The plan's credential, for callers that need it directly. */
export function planCredential(plan: Plan): string {
  return decryptSecret(plan.encryptedApiKey);
}
