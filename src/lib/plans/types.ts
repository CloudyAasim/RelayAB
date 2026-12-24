/**
 * src/lib/plans/types.ts
 *
 * A plan is what a client dials with a plan key. It comes in two shapes:
 *
 * - **Passthrough** (`minimax`, `custom`): a credentialed upstream *subscription*
 *   account (MiniMax MPlan, ...). The request is forwarded verbatim — path, body
 *   and response are the client's, and nothing is priced.
 * - **Local** (`local`): no vendor credential of its own. The plan names a
 *   model for clients to call and spreads those calls over a pool of this
 *   deployment's own providers. Like every plan key it never spends the relay
 *   pool: its tokens are recorded on the plan's ledger (`plan:<id>`), and the
 *   operator pays the providers' bills.
 *
 * It is intentionally separate from `MediaProvider` and `Provider`: neither of
 * those routes by plan.
 *
 * `kind` decides the shape. For the passthrough kinds it is otherwise
 * display-only — it picks an icon/label and a default probe path in the admin
 * UI, and an unknown kind still works; it just shows as "custom".
 */

export type PlanKind = "minimax" | "custom" | "local";

export const PLAN_KINDS: readonly PlanKind[] = ["minimax", "custom", "local"];

/**
 * What a local plan ("其它服务商") is for.
 *
 * The service type is a label the admin picks now and the routing layer can
 * branch on later. `translation` is the high-concurrency translation service
 * every existing local plan is; `general` is reserved for other local
 * services. Unknown stored values fall back to `translation`, so a row written
 * before this field existed keeps working.
 */
export const LOCAL_PLAN_TYPES = ["translation", "general"] as const;
export type LocalPlanType = (typeof LOCAL_PLAN_TYPES)[number];
export const DEFAULT_LOCAL_PLAN_TYPE: LocalPlanType = "translation";

export function isLocalPlanType(value: unknown): value is LocalPlanType {
  return typeof value === "string" && (LOCAL_PLAN_TYPES as readonly string[]).includes(value);
}

/** Stored or incoming type → the value the rest of the app should use. */
export function localPlanTypeOf(value: unknown): LocalPlanType {
  return isLocalPlanType(value) ? value : DEFAULT_LOCAL_PLAN_TYPE;
}

/**
 * One address a plan answers on.
 *
 * A vendor splits its own protocol across hosts — MiniMax serves the Code client
 * through `agent.minimax.cn/mavis/...` and the plain API through
 * `api.minimax.com` — and the two are not interchangeable: the same credential
 * gets a 401 on one surface and a 200 on the other. Mirroring that split is why
 * the gateway exposes several domains instead of one: `host` is the gateway
 * Host a client dialled (`agent.example.com`), and `baseUrl` is the vendor
 * address that host forwards to. Nothing is translated — the path, body and
 * response are the client's — so a plan is a *table of host → origin*.
 */
export interface PlanUpstream {
  /** Stable id within the plan; the admin UI uses it as a list key. */
  id: string;
  /**
   * The gateway host this upstream answers on, e.g. `agent.example.com`. Empty
   * means "catch-all": the upstream used when no other row names the Host.
   */
  host: string;
  /** Upstream origin plus any fixed prefix, e.g. `https://agent.minimax.cn/mavis/api/v1/llm`. */
  baseUrl: string;
  /** Path read to display remaining quota; falls back to the plan's `probePath`. */
  probePath?: string;
}

/**
 * One upstream a **local plan** spreads traffic over.
 *
 * An entry is a `(provider, model)` pair rather than a bare model name because
 * two providers commonly serve the *same* client model — DeepSeek and GLM both
 * offering `deepseek-chat` — and the pool has to hold both without one shadowing
 * the other. `model` is the client-facing name, so the entry still resolves
 * through its own provider's `modelMapping` when the request is sent.
 */
export interface PlanPoolEntry {
  /** Stable id within the plan; the admin UI uses it as a list key. */
  id: string;
  /** The provider this entry sends to. */
  providerId: string;
  /** The client-facing model name, as the provider's `modelMapping` spells it. */
  model: string;
  /** Relative share of traffic. `0` parks the entry without deleting it. */
  weight: number;
}

export interface Plan {
  id: string;
  name: string;
  kind: PlanKind;
  /**
   * The primary upstream's address, mirrored so a row written before plans had
   * several addresses keeps answering exactly as it did. Read `upstreamsOf()`
   * rather than this field: it is what actually routes.
   */
  baseUrl: string;
  encryptedApiKey: string;
  enabled: boolean;
  priority: number;
  /** The primary upstream's probe path, mirrored for the same reason. */
  probePath: string;
  /** Every host this plan answers on. Empty means "the mirrored `baseUrl`". */
  upstreams?: PlanUpstream[];
  /**
   * The model name a local plan's clients call, e.g. `web-translate`. It is a
   * name of the plan's own choosing: no provider has to define it, and it is
   * what `/v1/models` advertises for a local plan key. Empty on passthrough
   * plans, which serve whatever their vendor serves.
   */
  localModel?: string;
  /** Where a local plan sends its traffic. Empty on passthrough plans. */
  pool?: PlanPoolEntry[];
  /**
   * What a local plan is for. Present only on local plans; rows written before
   * the field existed read back as `translation`.
   */
  localType?: LocalPlanType;
  /**
   * Request parameters the gateway forces into every call through this local
   * plan, e.g. `reasoning_effort` or `thinking: { type: "disabled" }` to keep
   * a high-concurrency translation service fast. Absent/empty means the
   * client's own body is passed through unchanged.
   */
  parameters?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

/**
 * Whether a plan routes through this deployment instead of forwarding verbatim.
 *
 * Every caller that has to tell the two shapes apart asks this rather than
 * comparing `kind` to `"local"`, so the rule lives in one place.
 */
export function isLocalPlan(plan: Pick<Plan, "kind">): boolean {
  return plan.kind === "local";
}

/**
 * Lowercase a Host into the shape a `PlanUpstream.host` is stored in.
 *
 * Hosts arrive with the port nginx forwarded to (`agent.example.com:443`), in
 * whatever case the client typed, and IPv6 literals bracketed. Only the name is
 * compared, so everything but the name is dropped — otherwise an operator who
 * typed `Agent.example.com` would get a plan that never matches.
 */
export function normalizeHost(host: string | null | undefined): string {
  const raw = (host ?? "").trim().toLowerCase();
  if (!raw) return "";
  // A bracketed literal ends at the first `]`; a name ends before the first `:`.
  const bracketed = raw.startsWith("[");
  const nameEnd = bracketed ? raw.indexOf("]") + 1 : raw.indexOf(":");
  const name = nameEnd > 0 ? raw.slice(0, nameEnd) : raw;
  // A trailing dot is the DNS root, not part of the name.
  return name.endsWith(".") ? name.slice(0, -1) : name;
}

/** The upstream bound to `host`, falling back to the catch-all, else `undefined`. */
export function selectUpstream(
  upstreams: readonly PlanUpstream[],
  host: string | null | undefined,
): PlanUpstream | undefined {
  const wanted = normalizeHost(host);
  const exact = wanted ? upstreams.find((u) => normalizeHost(u.host) === wanted) : undefined;
  return exact ?? upstreams.find((u) => !normalizeHost(u.host));
}

/**
 * The upstream a *server-side* caller should use when no Host is in play: the
 * quota probe, which has no client request to read one from.
 */
export function defaultUpstream(
  upstreams: readonly PlanUpstream[],
): PlanUpstream | undefined {
  return upstreams.find((u) => !normalizeHost(u.host)) ?? upstreams[0];
}

/**
 * Every upstream a plan really has.
 *
 * Rows written before `upstreams` existed carry only `baseUrl`/`probePath`, and
 * so do test-built plans. Synthesising a catch-all for them keeps one code path
 * for both, and keeps an old row serving instead of failing every call.
 */
export function upstreamsOf(
  plan: Pick<Plan, "baseUrl" | "probePath" | "upstreams">,
): PlanUpstream[] {
  if (plan.upstreams && plan.upstreams.length > 0) return plan.upstreams;
  return [{ id: "default", host: "", baseUrl: plan.baseUrl, probePath: plan.probePath }];
}

/** What leaves the server: the encrypted key never does. */
export type PublicPlan = Omit<Plan, "encryptedApiKey">;

/**
 * A provider as the plan editor needs it: which client models it serves.
 *
 * Only the fields the pool editor renders are sent to the browser, rather than
 * the whole `PublicProvider` (headers, specs, credentials-adjacent config).
 */
export interface PlanProviderOption {
  id: string;
  name: string;
  enabled: boolean;
  /** Client-facing model names from the provider's `modelMapping`. */
  models: string[];
}
