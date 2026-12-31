/**
 * app/api/admin/plans/[id]/route.ts
 *
 * GET    /api/admin/plans/[id]
 * PATCH  /api/admin/plans/[id]  → edit fields; a blank apiKey keeps the stored one
 * DELETE /api/admin/plans/[id]
 */
import { defineRoute, fail, ok, readJson } from "@/lib/http/api";
import {
  deletePlan,
  getPlanById,
  PlanValidationError,
  toPublicPlan,
  updatePlan,
  type PlanPoolInput,
  type PlanUpstreamInput,
} from "@/lib/db/plans";
import type { LocalPlanType, PlanKind } from "@/lib/plans/types";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const plan = await getPlanById(params.id);
    if (!plan) {
      return fail("not_found", "Plan not found", 404);
    }
    return ok({ plan: toPublicPlan(plan) });
  },
});

export const PATCH = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req, params }) => {
    const parsed = await readJson(req, "Invalid JSON body");
    const body = (parsed ?? {}) as Record<string, unknown>;

    try {
      const plan = await updatePlan(params.id, {
        ...(typeof body.name === "string" ? { name: body.name.trim() } : {}),
        ...(typeof body.baseUrl === "string" ? { baseUrl: body.baseUrl.trim() } : {}),
        // Blank means "keep the stored key" — the panel never round-trips it.
        ...(typeof body.apiKey === "string" && body.apiKey ? { apiKey: body.apiKey } : {}),
        ...(typeof body.kind === "string" ? { kind: body.kind as PlanKind } : {}),
        ...(typeof body.enabled === "boolean" ? { enabled: body.enabled } : {}),
        ...(typeof body.priority === "number" ? { priority: body.priority } : {}),
        ...(typeof body.probePath === "string" ? { probePath: body.probePath } : {}),
        ...(Array.isArray(body.upstreams)
          ? { upstreams: body.upstreams as PlanUpstreamInput[] }
          : {}),
        ...(typeof body.localModel === "string" ? { localModel: body.localModel } : {}),
        ...(Array.isArray(body.pool) ? { pool: body.pool as PlanPoolInput[] } : {}),
        ...(typeof body.localType === "string"
          ? { localType: body.localType as LocalPlanType }
          : {}),
      });
      if (!plan) {
        return fail("not_found", "Plan not found", 404);
      }
      return ok({ plan: toPublicPlan(plan) });
    } catch (err) {
      if (err instanceof PlanValidationError) {
        return fail("bad_request", err.issues.join(" | "), 400);
      }
      throw err;
    }
  },
});

export const DELETE = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const removed = await deletePlan(params.id);
    if (!removed) {
      return fail("not_found", "Plan not found", 404);
    }
    return ok({ deletedPlanId: params.id });
  },
});
