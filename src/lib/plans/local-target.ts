/**
 * src/lib/plans/local-target.ts
 *
 * Pick the provider and pool entry that answers the next local-plan request.
 *
 * Lives apart from `local.ts` so the proxy can route an ordinary account key
 * that names a local plan's model without importing the HTTP handler layer
 * (which imports the proxy back, and would make a cycle).
 */
import { listProviders } from "@/lib/db/providers";
import { providerFaces, type Provider } from "@/lib/db/types";
import { servesSurface, type SurfaceId } from "@/lib/protocol/surface-routes";
import { pickPoolEntry } from "./pool";
import type { Plan, PlanPoolEntry } from "./types";

export type TargetResult =
  | { ok: true; entry: PlanPoolEntry; provider: Provider }
  | { ok: false; status: number; code: string; message: string };

/**
 * Pick the pool entry for the next request on `surface`.
 *
 * The provider list is the cached enabled set — the same one model routing
 * reads — so disabling a provider removes it from the rotation within the
 * cache window, exactly as it removes it from ordinary model routing. The
 * model mapping is re-checked here rather than trusted from save time: a
 * provider's models can be edited after the plan was saved.
 */
export async function chooseLocalPlanTarget(plan: Plan, surface: SurfaceId): Promise<TargetResult> {
  const pool = plan.pool ?? [];
  if (pool.length === 0) {
    return {
      ok: false,
      status: 503,
      code: "plan_unavailable",
      message: `Plan '${plan.name}' has no upstream pool configured`,
    };
  }

  const providers = await listProviders({ enabledOnly: true });
  const byId = new Map(providers.map((p) => [p.id, p]));
  const usable = pool.filter((entry) => {
    const provider = byId.get(entry.providerId);
    if (!provider) return false;
    if (!Object.prototype.hasOwnProperty.call(provider.modelMapping, entry.model)) return false;
    if (!servesSurface(provider, surface)) return false;
    // The Anthropic surface also reads the face flags, not only the route
    // table; a provider whose face is off cannot answer it even if a stale
    // route row says otherwise.
    if (surface === "anthropic-messages" && !providerFaces(provider).anthropic) return false;
    return true;
  });

  const entry = pickPoolEntry(plan.id, pool, usable);
  if (!entry) {
    return {
      ok: false,
      status: 503,
      code: "plan_unavailable",
      message: `No provider in plan '${plan.name}' can serve this request right now`,
    };
  }
  const provider = byId.get(entry.providerId);
  if (!provider) {
    // Unreachable while `usable` is derived from `byId`, but keeps the type
    // honest without a non-null assertion.
    return {
      ok: false,
      status: 503,
      code: "plan_unavailable",
      message: `No provider in plan '${plan.name}' can serve this request right now`,
    };
  }
  return { ok: true, entry, provider };
}
