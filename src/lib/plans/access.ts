/**
 * src/lib/plans/access.ts
 *
 * Which local plans ("其它服务商") an account may use.
 *
 * A local plan names a public model of its own and pools the deployment's
 * providers behind it. `allowedPlans` is the grant: the same list gates minting
 * a plan key on the plans page, and it is what lets an ordinary relay key see
 * and call that plan's model on `/v1/models` and the chat surfaces.
 *
 * Kept in one module so the catalogue and the proxy ask the same question the
 * same way: a model is advertised only when the call behind it will succeed.
 */
import { listPlans } from "@/lib/db/plans";
import type { ApiKey, User } from "@/lib/db/types";
import { isLibreTranslatePlan, isLocalPlan, type Plan } from "./types";

/** Enabled local plans whose model this account is granted access to. */
export async function listAccessibleLocalPlans(
  owner: User | null | undefined,
): Promise<Plan[]> {
  if (!owner) return [];
  const allowed = new Set(owner.allowedPlans ?? []);
  if (allowed.size === 0) return [];
  const plans = await listPlans({ enabledOnly: true });
  return plans.filter(
    (plan) =>
      isLocalPlan(plan) &&
      !isLibreTranslatePlan(plan) &&
      plan.enabled &&
      Boolean(plan.localModel) &&
      allowed.has(plan.id),
  );
}

/** The granted local plan that serves `model`, if there is one. */
export async function findAccessibleLocalPlanForModel(
  owner: User | null | undefined,
  model: string,
): Promise<Plan | null> {
  if (!owner || !model) return null;
  const plans = await listAccessibleLocalPlans(owner);
  return plans.find((plan) => plan.localModel === model) ?? null;
}

/** Whether this key is an ordinary relay key (not bound to a plan). */
export function isOrdinaryKey(key: Pick<ApiKey, "planId">): boolean {
  return !key.planId;
}
