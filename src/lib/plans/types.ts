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

export interface Plan {
  id: string;
  name: string;
  kind: PlanKind;
  /** Upstream origin plus any fixed prefix, e.g. `https://api.minimax.io`. */
  baseUrl: string;
  encryptedApiKey: string;
  enabled: boolean;
  priority: number;
  /** Path the admin panel GETs to display remaining quota. */
  probePath: string;
  createdAt: string;
  updatedAt: string;
}

/** What leaves the server: the encrypted key never does. */
export type PublicPlan = Omit<Plan, "encryptedApiKey">;
