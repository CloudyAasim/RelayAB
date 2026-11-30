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
 * - `node:sqlite` refuses to bind `undefined`, so defaults are filled in
 *   before the INSERT rather than left to SQL DEFAULTs.
 */
import { encryptSecret } from "../crypto/secrets";
import { generateId } from "../crypto/hashing";
import { getAll, getOne, rowToPlan, run, toDbBool } from "./sqlite";
import { PLAN_KINDS, type Plan, type PlanKind, type PublicPlan } from "../plans/types";

export interface CreatePlanInput {
  name: string;
  baseUrl: string;
  apiKey: string;
  kind?: PlanKind;
  enabled?: boolean;
  priority?: number;
  probePath?: string;
}

export interface UpdatePlanInput {
  name?: string;
  baseUrl?: string;
  apiKey?: string;
  kind?: PlanKind;
  enabled?: boolean;
  priority?: number;
  probePath?: string;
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

export function toPublicPlan(plan: Plan): PublicPlan {
  const { encryptedApiKey: _unused, ...rest } = plan;
  void _unused;
  return rest;
}

export async function createPlan(input: CreatePlanInput): Promise<Plan> {
  const now = new Date().toISOString();
  const plan: Plan = {
    id: generateId(),
    name: input.name,
    kind: normalizeKind(input.kind),
    baseUrl: input.baseUrl,
    encryptedApiKey: encryptSecret(input.apiKey),
    enabled: input.enabled ?? true,
    priority: input.priority ?? 1,
    probePath: normalizeProbePath(input.probePath),
    createdAt: now,
    updatedAt: now,
  };

  run(
    `INSERT INTO plans
       (id, name, kind, base_url, encrypted_api_key, enabled, priority, probe_path, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      plan.id,
      plan.name,
      plan.kind,
      plan.baseUrl ?? "",
      plan.encryptedApiKey,
      toDbBool(plan.enabled),
      plan.priority,
      plan.probePath,
      plan.createdAt,
      plan.updatedAt,
    ],
  );
  return plan;
}

export async function updatePlan(id: string, patch: UpdatePlanInput): Promise<Plan | null> {
  const existing = await getPlanById(id);
  if (!existing) return null;

  const merged: Plan = {
    ...existing,
    name: patch.name ?? existing.name,
    kind: patch.kind === undefined ? existing.kind : normalizeKind(patch.kind),
    baseUrl: patch.baseUrl ?? existing.baseUrl,
    encryptedApiKey: patch.apiKey ? encryptSecret(patch.apiKey) : existing.encryptedApiKey,
    enabled: patch.enabled === undefined ? existing.enabled : patch.enabled,
    priority: patch.priority ?? existing.priority,
    probePath:
      patch.probePath === undefined ? existing.probePath : normalizeProbePath(patch.probePath),
    updatedAt: new Date().toISOString(),
  };

  // Full-row UPDATE, one statement: a reader never sees a half-updated plan.
  run(
    `UPDATE plans SET
       name = ?, kind = ?, base_url = ?, encrypted_api_key = ?,
       enabled = ?, priority = ?, probe_path = ?, updated_at = ?
     WHERE id = ?`,
    [
      merged.name,
      merged.kind,
      merged.baseUrl,
      merged.encryptedApiKey,
      toDbBool(merged.enabled),
      merged.priority,
      merged.probePath,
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
  return run("DELETE FROM plans WHERE id = ?", [id]) > 0;
}
