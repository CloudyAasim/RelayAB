/**
 * app/api/admin/plans/route.ts
 *
 * GET  /api/admin/plans  → list (the vendor key never leaves the server)
 * POST /api/admin/plans  → create
 */
import { defineRoute, fail, ok, readJson } from "@/lib/http/api";
import {
  createPlan,
  listPlans,
  PlanValidationError,
  toPublicPlan,
  type PlanPoolInput,
  type PlanUpstreamInput,
} from "@/lib/db/plans";
import type { LocalPlanType, PlanKind } from "@/lib/plans/types";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async () => {
    const plans = await listPlans();
    return ok({ plans: plans.map(toPublicPlan) });
  },
});

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const parsed = await readJson(req, "Invalid JSON body");
    const body = (parsed ?? {}) as Record<string, unknown>;

    const kind = typeof body.kind === "string" ? (body.kind as PlanKind) : undefined;
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const baseUrl = typeof body.baseUrl === "string" ? body.baseUrl.trim() : "";
    const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    if (!name || (kind !== "local" && (!baseUrl || !apiKey))) {
      return fail(
        "bad_request",
        kind === "local"
          ? "name is required"
          : "name, baseUrl and apiKey are required",
        400,
      );
    }

    try {
      const plan = await createPlan({
        name,
        baseUrl,
        apiKey,
        ...(kind === undefined ? {} : { kind }),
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
      return ok({ plan: toPublicPlan(plan) });
    } catch (err) {
      if (err instanceof PlanValidationError) {
        return fail("bad_request", err.issues.join(" | "), 400);
      }
      throw err;
    }
  },
});
