/**
 * src/lib/db/plans.ts
 *
 * Repository for **plans**. A plan is what a client dials with a plan key, and
 * it comes in two shapes (see `plans/types.ts` for the rule that tells them
 * apart):
 *
 * - **Passthrough** (`minimax`, `custom`): a credentialed upstream subscription
 *   account (MiniMax MPlan, and anything else shaped the same way). It is not a
 *   model provider and not a media provider — nothing is routed by model name
 *   and nothing is charged per call. The whole row exists so the proxy can put a
 *   real vendor credential on a verbatim request.
 * - **Local** (`local`): no vendor credential at all. It names a model of its own
 *   (`local_model`) for clients to call and spreads those calls over the
 *   `(provider, model)` pairs in `pool`, which go through this deployment's own
 *   providers. Like every plan key it never spends the relay pool: tokens land
 *   on the plan's ledger (`plan:<id>`, credits 0).
 *
 * Schema:
 *   TABLE plans → one row per plan, vendor key encrypted at rest
 *
 * Design notes:
 * - The API key is encrypted with `encryptSecret` on write and only ever
 *   decrypted inside the proxy, never on the way to a client. `toPublicPlan`
 *   strips the ciphertext the same way `toPublicMediaProvider` does.
 * - A local row stores `base_url` and `encrypted_api_key` as empty strings. That
 *   is safe because only two places on the plan path ever call `decryptSecret`
 *   (`plans/proxy.ts`, `plans/quota.ts`) and neither is reached for a local plan.
 *   `encryptSecret("")` is deliberately *not* called: a zero-length plaintext
 *   yields a blob `decryptSecret` would reject as malformed, so the empty string
 *   is the honest representation of "this row has no credential".
 * - `probePath` is validated as a plain path here rather than trusted from the
 *   panel, because it is concatenated onto `baseUrl` when the admin clicks
 *   "probe" — the same origin/traversal checks the live proxy uses must hold.
 * - `upstreams` is the real routing table; `base_url` / `probe_path` mirror its
 *   primary row for the plan list and probes. `mirrorPrimary` is the single
 *   place that keeps the two in step — never write one without the other.
 * - `pool` entries are checked against the providers that exist *right now*, via
 *   `listProvidersFresh` — the writer's view, not the cached one. A
 *   `(provider, model)` pair no provider serves would otherwise be saved happily
 *   and only fail on the next real request, which is the worst place to find out.
 * - `node:sqlite` refuses to bind `undefined`, so defaults are filled in
 *   before the INSERT rather than left to SQL DEFAULTs.
 */
import { encryptSecret } from "../crypto/secrets";
import { generateId } from "../crypto/hashing";
import { getAll, getOne, rowToPlan, run, toDbBool, withTransaction } from "./sqlite";
import { listProvidersFresh } from "./providers";
import {
  LOCAL_PLAN_TYPES,
  PLAN_KINDS,
  defaultUpstream,
  isLocalPlan,
  isLocalPlanType,
  localPlanTypeOf,
  normalizeHost,
  type LocalPlanType,
  type Plan,
  type PlanKind,
  type PlanPoolEntry,
  type PlanUpstream,
  type PublicPlan,
} from "../plans/types";
import { normalizeLocalPlanParameters } from "../plans/parameters";

/** One host → origin row as the admin API accepts it. */
export interface PlanUpstreamInput {
  id?: string;
  host?: string;
  baseUrl: string;
  probePath?: string;
}

/** One `(provider, model)` pool row as the admin API accepts it. */
export interface PlanPoolInput {
  id?: string;
  providerId: string;
  model: string;
  weight?: number;
  /** Request parameters forced into calls routed to this model. */
  parameters?: Record<string, unknown>;
}

export interface CreatePlanInput {
  name: string;
  /** Required for a passthrough plan, ignored (stored empty) for a local one. */
  baseUrl?: string;
  /** Required for a passthrough plan, ignored (stored empty) for a local one. */
  apiKey?: string;
  kind?: PlanKind;
  enabled?: boolean;
  priority?: number;
  probePath?: string;
  /** Every address the plan answers on; omitted means "just `baseUrl`". */
  upstreams?: PlanUpstreamInput[];
  /** The model name a local plan's clients call; required for `kind: "local"`. */
  localModel?: string;
  /** Where a local plan spreads its traffic; required for `kind: "local"`. */
  pool?: PlanPoolInput[];
  /** What the local service is for; defaults to high-concurrency translation. */
  localType?: LocalPlanType;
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
  /** Replaces the whole pool. Omitted means "leave it alone". */
  pool?: PlanPoolInput[];
  /** Replaces the client-facing model name. Omitted means "leave it alone". */
  localModel?: string;
  /** Replaces the local service type. Omitted means "leave it alone". */
  localType?: LocalPlanType;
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

function normalizeLocalType(value: unknown): LocalPlanType {
  if (value === undefined || value === null || value === "") return "translation";
  if (!isLocalPlanType(value)) {
    throw new PlanValidationError([`localType must be one of: ${LOCAL_PLAN_TYPES.join(", ")}`]);
  }
  return value;
}

/**
 * A LibreTranslate service's upstream origin.
 *
 * It is stored in the same `base_url` column passthrough plans use, so existing
 * rows and readers needed no schema change. Query and fragment are refused for
 * the same reason passthrough upstreams refuse them: the proxy appends the
 * client's `/translate`, `/detect`, `/languages` path to this value.
 */
function normalizeLibreTranslateBaseUrl(value: string | undefined): string {
  const v = (value ?? "").trim();
  if (!v) {
    throw new PlanValidationError(["baseUrl is required for a LibreTranslate service"]);
  }
  let parsed: URL;
  try {
    parsed = new URL(v);
  } catch {
    throw new PlanValidationError([`baseUrl "${v}" is not a valid URL`]);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new PlanValidationError(["baseUrl must be http or https"]);
  }
  if (parsed.search || parsed.hash) {
    throw new PlanValidationError(["baseUrl must not contain a query or fragment"]);
  }
  return v.replace(/\/+$/, "");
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
 * Validate the `(provider, model)` pool an admin sent for a local plan.
 *
 * Every entry is checked against the providers that exist *right now*, through
 * `listProvidersFresh` — the writer's view, not the cached one. A pair no
 * provider serves would otherwise be saved happily and only fail on the next
 * real request, which is the worst place to find out. The pair is the unit, not
 * the model: the same client model served by two providers is two entries and
 * both have to survive, or one would silently shadow the other.
 *
 * A `weight` of 0 or less is allowed and means "parked" — the entry stays in the
 * table but is skipped when traffic is spread — so at least one entry has to be
 * positive, or the plan would have nowhere to send anything.
 */
async function normalizePool(rows: PlanPoolInput[]): Promise<PlanPoolEntry[]> {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new PlanValidationError(["pool must contain at least one provider/model pair"]);
  }

  const providers = await listProvidersFresh();
  const byId = new Map(providers.map((p) => [p.id, p]));

  const issues: string[] = [];
  const pool: PlanPoolEntry[] = [];
  const seen = new Set<string>();
  const ids = new Set<string>();
  for (const [index, row] of rows.entries()) {
    const label = `pool[${index}]`;
    const providerId = (row?.providerId ?? "").trim();
    const model = (row?.model ?? "").trim();
    if (!providerId) {
      issues.push(`${label}.providerId is required`);
      continue;
    }
    if (!model) {
      issues.push(`${label}.model is required`);
      continue;
    }
    const provider = byId.get(providerId);
    if (!provider) {
      issues.push(`${label}.providerId "${providerId}" does not exist`);
      continue;
    }
    // A disabled provider is accepted: enabling and disabling one is a routine
    // operational move, and refusing to save the plan would not stop traffic
    // from reaching it later anyway. The forwarding path skips entries whose
    // provider is gone or switched off.
    if (!Object.prototype.hasOwnProperty.call(provider.modelMapping, model)) {
      issues.push(`${label}: provider "${provider.name}" does not serve model "${model}"`);
      continue;
    }
    // `\0` cannot occur in either half, so the pair cannot collide by
    // concatenation the way `"a" + "bc"` and `"ab" + "c"` would.
    const key = `${providerId}\u0000${model}`;
    if (seen.has(key)) {
      issues.push(`${label}: "${provider.name}" + "${model}" appears in the pool twice`);
      continue;
    }
    seen.add(key);

    // The rotation keeps one cursor per entry id, so two entries sharing an
    // id would share a turn instead of each getting their own. An explicit id
    // supplied twice is a caller error; an id we mint for a new row must avoid
    // existing ids, because deleting an earlier entry can leave an existing
    // `pool-1` at a different index and adding a row would otherwise collide.
    const explicitId = typeof row.id === "string" && row.id ? row.id : "";
    let id = explicitId || `pool-${index}`;
    if (explicitId) {
      if (ids.has(id)) {
        issues.push(`${label}.id "${id}" is already used by another pool entry`);
        continue;
      }
    } else {
      let suffix = 1;
      while (ids.has(id)) id = `pool-${index}-${suffix++}`;
    }
    ids.add(id);

    const normalizedParameters = normalizeLocalPlanParameters(row.parameters ?? {});
    if (!normalizedParameters.ok) {
      issues.push(
        ...normalizedParameters.issues.map((issue) => `${label}.parameters: ${issue}`),
      );
      continue;
    }

    // An omitted weight means the ordinary share (1); an explicit 0 or less
    // parks the entry. Treating `undefined` as 0 would have parked every entry
    // a minimal API client sent without a weight.
    const requestedWeight = row.weight === undefined || row.weight === null ? 1 : Number(row.weight);
    const entryParameters = normalizedParameters.parameters;
    pool.push({
      id,
      providerId,
      model,
      weight: Number.isFinite(requestedWeight) && requestedWeight > 0 ? requestedWeight : 0,
      ...(Object.keys(entryParameters).length > 0 ? { parameters: entryParameters } : {}),
    });
  }

  if (issues.length === 0 && pool.every((entry) => entry.weight <= 0)) {
    issues.push("pool must have at least one entry with a weight above 0");
  }
  if (issues.length > 0) throw new PlanValidationError(issues);
  return pool;
}

/**
 * The model name a local plan's clients call.
 *
 * Nothing else in the deployment defines it, so the only thing to check is that
 * there is one at all: it is matched verbatim against the request's `model`, and
 * an empty name would make the plan unreachable while still looking configured.
 */
function normalizeLocalModel(model: string | undefined): string {
  const value = (model ?? "").trim();
  if (!value) {
    throw new PlanValidationError(["localModel is required for a local plan"]);
  }
  if (/[\u0000-\u001f]/.test(value)) {
    throw new PlanValidationError([`localModel "${value}" must not contain control characters`]);
  }
  return value;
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
  const { encryptedApiKey, ...rest } = plan;
  return { ...rest, hasApiKey: encryptedApiKey.length > 0 };
}

export async function createPlan(input: CreatePlanInput): Promise<Plan> {
  const now = new Date().toISOString();
  const kind = normalizeKind(input.kind);
  const local = isLocalPlan({ kind });
  const localType = local ? normalizeLocalType(input.localType) : undefined;
  const libre = local && localType === "libretranslate";
  const probePath = normalizeProbePath(input.probePath);
  const baseUrl = (input.baseUrl ?? "").trim();
  const apiKey = (input.apiKey ?? "").trim();

  // Which fields are required depends on the shape, so they are checked here
  // rather than by the caller: the admin API accepts one body for both, and a
  // passthrough row saved without an address would only fail on the next call.
  const issues: string[] = [];
  if (!local) {
    if (!baseUrl) issues.push("baseUrl is required");
    if (!apiKey) issues.push("apiKey is required");
  }
  if (issues.length > 0) throw new PlanValidationError(issues);

  const upstreams = local
    ? []
    : upstreamsFor(input.upstreams, [{ id: "default", host: "", baseUrl, probePath }]);
  // A LibreTranslate service uses base_url for its upstream origin and the
  // encrypted key for its optional upstream credential; the pool/local model
  // fields belong to the chat-pool kind and stay empty.
  const libreBaseUrl = libre ? normalizeLibreTranslateBaseUrl(baseUrl) : "";
  const primary = mirrorPrimary(upstreams, {
    baseUrl: local ? (libre ? libreBaseUrl : "") : baseUrl,
    probePath,
  });
  const localModel = local && !libre ? normalizeLocalModel(input.localModel) : "";
  const pool = local && !libre ? await normalizePool(input.pool ?? []) : [];
  const encryptedApiKey = local
    ? libre && apiKey
      ? encryptSecret(apiKey)
      : ""
    : encryptSecret(apiKey);

  const plan: Plan = {
    id: generateId(),
    name: input.name,
    kind,
    baseUrl: primary.baseUrl,
    encryptedApiKey,
    enabled: input.enabled ?? true,
    priority: input.priority ?? 1,
    probePath: primary.probePath,
    upstreams,
    localModel,
    pool,
    ...(local ? { localType } : {}),
    createdAt: now,
    updatedAt: now,
  };

  run(
    `INSERT INTO plans
       (id, name, kind, base_url, encrypted_api_key, enabled, priority, probe_path,
        upstreams, local_model, pool, local_type, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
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
      localModel,
      JSON.stringify(pool),
      localType ?? "",
      plan.createdAt,
      plan.updatedAt,
    ],
  );
  return plan;
}

export async function updatePlan(id: string, patch: UpdatePlanInput): Promise<Plan | null> {
  const existing = await getPlanById(id);
  if (!existing) return null;

  const kind = patch.kind === undefined ? existing.kind : normalizeKind(patch.kind);
  const local = isLocalPlan({ kind });
  const existingLocal = isLocalPlan(existing);
  const existingLibre =
    existingLocal && localPlanTypeOf(existing.localType ?? "translation") === "libretranslate";
  const localType = local ? normalizeLocalType(patch.localType ?? existing.localType) : undefined;
  const libre = local && localType === "libretranslate";

  // Turning a local plan back into a passthrough one has to bring the address and
  // the credential with it. Accepting the patch without them would leave a row
  // that looks configured, holds no upstream, and answers `plan_unavailable` on
  // every call — the kind of row nobody notices until a client is already down.
  if (!local && existingLocal) {
    const issues: string[] = [];
    if (patch.upstreams === undefined && !(patch.baseUrl ?? "").trim()) {
      issues.push("baseUrl is required when switching a local plan back to passthrough");
    }
    if (!patch.apiKey) {
      issues.push("apiKey is required when switching a local plan back to passthrough");
    }
    if (issues.length > 0) throw new PlanValidationError(issues);
  }

  // A patch that changes `baseUrl` without a new table is editing the
  // catch-all's address. Rows bound to a host are left where they are. A local
  // plan has no address table at all, and switching one back to passthrough
  // seeds its catch-all from the supplied address.
  let upstreams = local ? [] : existing.upstreams;
  if (!local) {
    if (patch.upstreams !== undefined) {
      upstreams = normalizeUpstreams(patch.upstreams);
    } else if (upstreams.length === 0) {
      upstreams = [
        {
          id: "default",
          host: "",
          baseUrl: (patch.baseUrl ?? existing.baseUrl).trim(),
          probePath: normalizeProbePath(patch.probePath ?? existing.probePath),
        },
      ];
    } else if (patch.baseUrl !== undefined || patch.probePath !== undefined) {
      const primaryUpstream = defaultUpstream(upstreams);
      upstreams = upstreams.map((u) =>
        u === primaryUpstream
          ? {
              ...u,
              baseUrl: (patch.baseUrl ?? u.baseUrl).trim(),
              ...(patch.probePath === undefined ? {} : { probePath: normalizeProbePath(patch.probePath) }),
            }
          : u,
      );
    }
  }

  let localBaseUrl = "";
  let localEncryptedApiKey = "";
  let localModel = "";
  let pool: PlanPoolEntry[] = [];
  if (local) {
    if (libre) {
      const requestedBase =
        patch.baseUrl !== undefined ? patch.baseUrl : existingLibre ? existing.baseUrl : "";
      localBaseUrl = normalizeLibreTranslateBaseUrl(requestedBase);
      const freshKey = patch.apiKey?.trim() ?? "";
      localEncryptedApiKey = freshKey
        ? encryptSecret(freshKey)
        : existingLibre
          ? existing.encryptedApiKey
          : "";
      localModel = "";
      pool = [];
    } else {
      // The pool is only re-validated when the patch carries one. A rename would
      // otherwise start failing because a provider was deleted in the meantime,
      // and the request path skips entries whose provider is gone or switched off
      // anyway. Switching from a LibreTranslate service needs fresh pool fields.
      localModel = normalizeLocalModel(
        patch.localModel ?? (existingLibre ? "" : existing.localModel),
      );
      pool =
        patch.pool === undefined
          ? existingLibre
            ? []
            : existing.pool ?? []
          : await normalizePool(patch.pool);
      if (pool.length === 0) {
        throw new PlanValidationError(["pool must contain at least one provider/model pair"]);
      }
    }
  }

  const primary = mirrorPrimary(upstreams, {
    baseUrl: local ? localBaseUrl : patch.baseUrl ?? existing.baseUrl,
    probePath: patch.probePath === undefined ? existing.probePath : normalizeProbePath(patch.probePath),
  });

  const merged: Plan = {
    ...existing,
    name: patch.name ?? existing.name,
    kind,
    baseUrl: primary.baseUrl,
    encryptedApiKey: local
      ? localEncryptedApiKey
      : patch.apiKey
        ? encryptSecret(patch.apiKey)
        : existing.encryptedApiKey,
    enabled: patch.enabled === undefined ? existing.enabled : patch.enabled,
    priority: patch.priority ?? existing.priority,
    probePath: primary.probePath,
    upstreams,
    localModel,
    pool,
    ...(local ? { localType } : {}),
    updatedAt: new Date().toISOString(),
  };
  if (!local) {
    // A row switched back to passthrough must not keep local-only fields that
    // a later switch to local would silently revive.
    delete merged.localType;
  }

  // Full-row UPDATE, one statement: a reader never sees a half-updated plan.
  run(
    `UPDATE plans SET
       name = ?, kind = ?, base_url = ?, encrypted_api_key = ?,
       enabled = ?, priority = ?, probe_path = ?, upstreams = ?,
       local_model = ?, pool = ?, local_type = ?, updated_at = ?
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
      merged.localModel,
      JSON.stringify(pool),
      localType ?? "",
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
