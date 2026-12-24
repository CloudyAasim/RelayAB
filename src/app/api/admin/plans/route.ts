/**
 * app/api/admin/plans/route.ts
 *
 * GET  /api/admin/plans → list (the vendor key never leaves the server)
 * POST /api/admin/plans → create
 *
 * A passthrough plan is a credentialed upstream account, so the only things that
 * describe it are the base URL, the key, and where to read its remaining quota.
 * There is no spec to validate and no model table: nothing is routed by name.
 *
 * A local plan is the other shape: no vendor account, but a model name of its own
 * (`localModel`) and a `pool` of `(provider, model)` pairs to spread calls over.
 * Which fields are required therefore depends on `kind`, and the checks that are
 * kind-aware live in `createPlan` — this handler only checks the shapes it can
 * see without the database, so a local plan is not asked for a base URL and a key
 * it would have to leave empty.
 */
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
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

async function requireAdmin(): Promise<NextResponse | null> {
  const me = await getCurrentUser();
  if (!me || me.role !== "admin") {
    return NextResponse.json(
      { ok: false, error: { code: "forbidden", message: "Admin required" } },
      { status: 403 },
    );
  }
  return null;
}

export async function GET(): Promise<Response> {
  const denied = await requireAdmin();
  if (denied) return denied;
  const plans = await listPlans();
  return NextResponse.json({ ok: true, data: { plans: plans.map(toPublicPlan) } });
}

export async function POST(req: Request): Promise<Response> {
  const denied = await requireAdmin();
  if (denied) return denied;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    body = (parsed ?? {}) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "bad_json", message: "Invalid JSON body" } },
      { status: 400 },
    );
  }

  const kind = typeof body.kind === "string" ? (body.kind as PlanKind) : undefined;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const baseUrl = typeof body.baseUrl === "string" ? body.baseUrl.trim() : "";
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  // A local plan has no upstream account: it names a model of its own instead.
  // Its own required fields are checked in `createPlan`, which is the one place
  // that knows what a local plan needs.
  if (!name || (kind !== "local" && (!baseUrl || !apiKey))) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "bad_request",
          message:
            kind === "local"
              ? "name is required"
              : "name, baseUrl and apiKey are required",
        },
      },
      { status: 400 },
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
      // Validated row by row in `createPlan`, so the shape is only checked here.
      ...(Array.isArray(body.upstreams)
        ? { upstreams: body.upstreams as PlanUpstreamInput[] }
        : {}),
      ...(typeof body.localModel === "string" ? { localModel: body.localModel } : {}),
      ...(Array.isArray(body.pool) ? { pool: body.pool as PlanPoolInput[] } : {}),
      ...(typeof body.localType === "string"
        ? { localType: body.localType as LocalPlanType }
        : {}),
      ...(body.parameters !== undefined
        ? {
            parameters:
              body.parameters === null
                ? {}
                : (body.parameters as Record<string, unknown>),
          }
        : {}),
    });
    return NextResponse.json({ ok: true, data: { plan: toPublicPlan(plan) } });
  } catch (err) {
    if (err instanceof PlanValidationError) {
      return NextResponse.json(
        { ok: false, error: { code: "bad_request", message: err.issues.join(" | ") } },
        { status: 400 },
      );
    }
    throw err;
  }
}
