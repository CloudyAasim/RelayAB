/**
 * src/lib/plans/types.ts
 *
 * A plan is a credentialed upstream *subscription* account (MiniMax Token Plan,
 * M Plan, ...) that RelayAB forwards to verbatim. It is intentionally separate
 * from `MediaProvider` and `Provider`: neither of those routes by plan, and
 * neither should ever be charged per call the way plans are not.
 *
 * `kind` is display-only — it picks an icon/label and a default probe path in
 * the admin UI. The proxy never branches on it, so an unknown kind still
 * works; it just shows as "custom".
 */

export type PlanKind = "minimax" | "custom";

export const PLAN_KINDS: readonly PlanKind[] = ["minimax", "custom"];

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
  createdAt: string;
  updatedAt: string;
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
