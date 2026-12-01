/**
 * src/lib/db/plans.ts
 *
 * Repository for **plans** — credentialed upstream subscription accounts
 * (MiniMax Token Plan / M Plan, and anything else shaped the same way). A plan
 * is not a model provider and not a media provider: requests are not routed by
 * model name and nothing is charged per call. The whole row exists so the
 * proxy can put a real vendor credential on a verbatim request.
 *
 * Schema:
 *   TABLE plans → one row per account, key encrypted at rest
 *
 * Design notes:
 * - The API key is encrypted with `encryptSecret` on write and only ever
 *   decrypted inside the proxy, never on the way to a client. `toPublicPlan`
 *   strips the ciphertext the same way `toPublicMediaProvider` does.
 * - `probePath` is validated as a plain path here rather than trusted from the
 *   panel, because it is concatenated onto `baseUrl` when the admin clicks
 *   "probe" — the same origin/traversal checks the live proxy uses must hold.
 * - `upstreams` is the real routing table; `base_url` / `probe_path` are its
 *   mirror for the catch-all row, so a row written before plans had several
 *   addresses still answers exactly as it did. `mirrorPrimary` is the single
 *   place that keeps the two in step — never write one without the other.
 * - `node:sqlite` refuses to bind `undefined`, so defaults are filled in
 *   before the INSERT rather than left to SQL DEFAULTs.
 */
import { encryptSecret } from "../crypto/secrets";
import { generateId } from "../crypto/hashing";
import { getAll, getOne, rowToPlan, run, toDbBool, withTransaction } from "./sqlite";
import {
  PLAN_KINDS,
  defaultUpstream,
  normalizeHost,
  upstreamsOf,
  type Plan,
  type PlanKind,
  type PlanUpstream,
  type PublicPlan,
} from "../plans/types";

/** One host → origin row as the admin API accepts it. */
export interface PlanUpstreamInput {
  id?: string;
  host?: string;
  baseUrl: string;
  probePath?: string;
}

export interface CreatePlanInput {
  name: string;
  baseUrl: string;
  apiKey: string;
  kind?: PlanKind;
  enabled?: boolean;
  priority?: number;
  probePath?: string;
  /** Every address the plan answers on; omitted means "just `baseUrl`". */
  upstreams?: PlanUpstreamInput[];
}

export interface UpdatePlanInput {
  name?: string;
  baseUrl?: string;
  apiKey?: string;
  kind?: PlanKind;
  enabled?: boolean;
  priority?: number;
  probePath?: string;
  /** Replaces the whole table. Omitted means "leave it alone". */
  upstreams?: PlanUpstreamInput[];
}

export class PlanValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super("Invalid plan configuration");
    this.name = "PlanValidationError";
  }
}

function normalizeKind(kind: PlanKind | undefined): PlanKind {
  if (kind === undefined) return "minimax";
  if (!PLAN_KINDS.includes(kind)) {
    throw new PlanValidationError([`kind must be one of: ${PLAN_KINDS.join(", ")}`]);
  }
  return kind;
}

/**
 * A probe path must be a plain absolute path. It is appended to `baseUrl`, so
 * the same path-traversal and absolute-URL tricks the live proxy rejects are
 * rejected here instead of producing an unprobeable row.
 */
function normalizeProbePath(path: string | undefined): string {
  const value = (path ?? "").trim() || "/v1/token_plan/remains";
  if (!value.startsWith("/")) {
    throw new PlanValidationError([`probePath "${value}" must start with /`]);
  }
  if (/\.\.|%2e|%2f|%5c/i.test(value) || value.includes("\\") || value.includes("\0")) {
    throw new PlanValidationError([`probePath "${value}" is not a plain path`]);
  }
  if (value.includes("?") || value.includes("#")) {
    throw new PlanValidationError([`probePath "${value}" must not contain a query or fragment`]);
  }
  return value;
}

/**
 * Validate the upstream table the admin sent.
 *
 * Every row is checked as if it were the live target — an origin URL that
 * `resolvePlanTarget` would refuse, or two rows bound to the same Host, would
 * otherwise only fail on the next real request, which is the worst place to
 * find out. `undefined` is *not* normalised to `[]` here: the caller uses it to
 * mean "leave the table alone", which is different from "there is no table".
 */
function normalizeUpstreams(rows: PlanUpstreamInput[]): PlanUpstream[] {
  const issues: string[] = [];
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new PlanValidationError(["upstreams must contain at least one address"]);
  }

  const upstreams: PlanUpstream[] = [];
  const seen = new Set<string>();
  let catchAll = false;
  for (const [index, row] of rows.entries()) {
    const label = `upstreams[${index}]`;
    const baseUrl = (row?.baseUrl ?? "").trim();
    if (!baseUrl) {
      issues.push(`${label}.baseUrl is required`);
      continue;
    }
    let parsed: URL;
    try {
      parsed = new URL(baseUrl);
    } catch {
      issues.push(`${label}.baseUrl "${baseUrl}" is not a valid URL`);
      continue;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      issues.push(`${label}.baseUrl must be http or https`);
      continue;
    }
    if (parsed.search || parsed.hash) {
      issues.push(`${label}.baseUrl must not contain a query or fragment`);
      continue;
    }

    const host = normalizeHost(row.host);
    if (host) {
      if (seen.has(host)) {
        issues.push(`${label}.host "${host}" is bound twice`);
        continue;
      }
      seen.add(host);
    } else if (catchAll) {
      issues.push(`${label}.host is empty but another upstream is already the catch-all`);
      continue;
    } else {
      catchAll = true;
    }

    const probePath = row.probePath?.trim();
    upstreams.push({
      id: typeof row.id === "string" && row.id ? row.id : `upstream-${index}`,
      host,
      baseUrl: baseUrl.replace(/\/$/, ""),
      ...(probePath ? { probePath: normalizeProbePath(probePath) } : {}),
    });
  }

  if (issues.length > 0) throw new PlanValidationError(issues);
  return upstreams;
}

/**
 * Keep `base_url` / `probe_path` equal to the catch-all upstream's address.
 *
 * Those two columns predate the table and are still what a downgraded build
 * reads, so they must not drift. When the table has no catch-all (every row is
 * host-bound) the first row stands in: a single-address reader then gets a
 * working address rather than an empty string.
 */
function mirrorPrimary(
  upstreams: PlanUpstream[],
  fallback: { baseUrl: string; probePath: string },
): { baseUrl: string; probePath: string } {
  const primary = defaultUpstream(upstreams);
  return {
    baseUrl: primary?.baseUrl ?? fallback.baseUrl,
    probePath: primary?.probePath ?? fallback.probePath,
  };
}

/** The table as it should be stored, given what the caller did or did not send. */
function upstreamsFor(
  rows: PlanUpstreamInput[] | undefined,
  fallback: PlanUpstream[],
): PlanUpstream[] {
  return rows === undefined ? fallback : normalizeUpstreams(rows);
}

export function toPublicPlan(plan: Plan): PublicPlan {
  const { encryptedApiKey: _unused, ...rest } = plan;
  void _unused;
  return rest;
}

export async function createPlan(input: CreatePlanInput): Promise<Plan> {
  const now = new Date().toISOString();
  const probePath = normalizeProbePath(input.probePath);
  const upstreams = upstreamsFor(input.upstreams, [
    { id: "default", host: "", baseUrl: input.baseUrl, probePath },
  ]);
  const primary = mirrorPrimary(upstreams, { baseUrl: input.baseUrl, probePath });

  const plan: Plan = {
    id: generateId(),
    name: input.name,
    kind: normalizeKind(input.kind),
    baseUrl: primary.baseUrl,
    encryptedApiKey: encryptSecret(input.apiKey),
    enabled: input.enabled ?? true,
    priority: input.priority ?? 1,
    probePath: primary.probePath,
    upstreams,
    createdAt: now,
    updatedAt: now,
  };

  run(
    `INSERT INTO plans
       (id, name, kind, base_url, encrypted_api_key, enabled, priority, probe_path, upstreams, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [
      plan.id,
      plan.name,
      plan.kind,
      plan.baseUrl ?? "",
      plan.encryptedApiKey,
      toDbBool(plan.enabled),
      plan.priority,
      plan.probePath,
      JSON.stringify(upstreams),
      plan.createdAt,
      plan.updatedAt,
    ],
  );
  return plan;
}

export async function updatePlan(id: string, patch: UpdatePlanInput): Promise<Plan | null> {
  const existing = await getPlanById(id);
  if (!existing) return null;

  // A patch that changes `baseUrl` without a new table is editing the
  // catch-all's address — that is what those two fields have always meant.
  // Rows bound to a host are left where they are.
  let upstreams = upstreamsOf(existing);
  if (patch.upstreams !== undefined) {
    upstreams = normalizeUpstreams(patch.upstreams);
  } else if (patch.baseUrl !== undefined || patch.probePath !== undefined) {
    const primary = defaultUpstream(upstreams);
    upstreams = upstreams.map((u) =>
      u === primary
        ? {
            ...u,
            baseUrl: (patch.baseUrl ?? u.baseUrl).trim(),
            ...(patch.probePath === undefined ? {} : { probePath: normalizeProbePath(patch.probePath) }),
          }
        : u,
    );
  }

  const primary = mirrorPrimary(upstreams, {
    baseUrl: patch.baseUrl ?? existing.baseUrl,
    probePath: patch.probePath === undefined ? existing.probePath : normalizeProbePath(patch.probePath),
  });

  const merged: Plan = {
    ...existing,
    name: patch.name ?? existing.name,
    kind: patch.kind === undefined ? existing.kind : normalizeKind(patch.kind),
    baseUrl: primary.baseUrl,
    encryptedApiKey: patch.apiKey ? encryptSecret(patch.apiKey) : existing.encryptedApiKey,
    enabled: patch.enabled === undefined ? existing.enabled : patch.enabled,
    priority: patch.priority ?? existing.priority,
    probePath: primary.probePath,
    upstreams,
    updatedAt: new Date().toISOString(),
  };

  // Full-row UPDATE, one statement: a reader never sees a half-updated plan.
  run(
    `UPDATE plans SET
       name = ?, kind = ?, base_url = ?, encrypted_api_key = ?,
       enabled = ?, priority = ?, probe_path = ?, upstreams = ?, updated_at = ?
     WHERE id = ?`,
    [
      merged.name,
      merged.kind,
      merged.baseUrl,
      merged.encryptedApiKey,
      toDbBool(merged.enabled),
      merged.priority,
      merged.probePath,
      JSON.stringify(upstreams),
      merged.updatedAt,
      id,
    ],
  );
  return merged;
}

export async function getPlanById(id: string): Promise<Plan | null> {
  if (!id) return null;
  return getOne("SELECT * FROM plans WHERE id = ?", [id], rowToPlan);
}

export async function listPlans(opts: { enabledOnly?: boolean } = {}): Promise<Plan[]> {
  return opts.enabledOnly
    ? getAll("SELECT * FROM plans WHERE enabled = 1 ORDER BY priority ASC", [], rowToPlan)
    : getAll("SELECT * FROM plans ORDER BY priority ASC", [], rowToPlan);
}

export async function deletePlan(id: string): Promise<boolean> {
  // A plan key selects a plan; once the plan is gone the key can only ever get
  // `plan_unavailable`, and it would linger in the owner's key count with
  // nothing in the UI to explain or revoke it. Delete the keys with the plan.
  // The usage rows stay: they record traffic that already happened.
  return withTransaction(async () => {
    run("DELETE FROM api_keys WHERE plan_id = ?", [id]);
    return run("DELETE FROM plans WHERE id = ?", [id]) > 0;
  });
}
