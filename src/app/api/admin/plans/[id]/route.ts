/**
 * app/api/admin/plans/[id]/route.ts
 *
 * GET    /api/admin/plans/[id]
 * PATCH  /api/admin/plans/[id] → edit fields; a blank apiKey keeps the stored one
 * DELETE /api/admin/plans/[id]
 *
 * A patch is applied field by field, so a panel that only knows about half the
 * shape cannot blank the other half by omission: an absent `localModel` or `pool`
 * leaves the stored value alone, and an absent `apiKey` keeps the stored
 * credential. Switching a row between the passthrough and local shapes is
 * validated in `updatePlan`, which is where the requirements of each shape are
 * known.
 */
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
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

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const denied = await requireAdmin();
  if (denied) return denied;
  const { id } = await context.params;
  const plan = await getPlanById(id);
  if (!plan) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "Plan not found" } },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, data: { plan: toPublicPlan(plan) } });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const denied = await requireAdmin();
  if (denied) return denied;
  const { id } = await context.params;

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

  try {
    const plan = await updatePlan(id, {
      ...(typeof body.name === "string" ? { name: body.name.trim() } : {}),
      ...(typeof body.baseUrl === "string" ? { baseUrl: body.baseUrl.trim() } : {}),
      // Blank means "keep the stored key" — the panel never round-trips it.
      ...(typeof body.apiKey === "string" && body.apiKey ? { apiKey: body.apiKey } : {}),
      ...(typeof body.kind === "string" ? { kind: body.kind as PlanKind } : {}),
      ...(typeof body.enabled === "boolean" ? { enabled: body.enabled } : {}),
      ...(typeof body.priority === "number" ? { priority: body.priority } : {}),
      ...(typeof body.probePath === "string" ? { probePath: body.probePath } : {}),
      // An array replaces the whole table; absent leaves it untouched.
      ...(Array.isArray(body.upstreams)
        ? { upstreams: body.upstreams as PlanUpstreamInput[] }
        : {}),
      // Same rule for a local plan's own two fields. A blank `localModel` is
      // passed through rather than ignored, so the error names the field the
      // operator emptied instead of silently keeping the old name.
      ...(typeof body.localModel === "string" ? { localModel: body.localModel } : {}),
      ...(Array.isArray(body.pool) ? { pool: body.pool as PlanPoolInput[] } : {}),
      ...(typeof body.localType === "string"
        ? { localType: body.localType as LocalPlanType }
        : {}),
      // `{}` clears the forced parameters; a non-object is refused by the
      // repository with a named validation issue rather than silently ignored.
      ...(body.parameters !== undefined
        ? {
            parameters:
              body.parameters === null
                ? {}
                : (body.parameters as Record<string, unknown>),
          }
        : {}),
    });
    if (!plan) {
      return NextResponse.json(
        { ok: false, error: { code: "not_found", message: "Plan not found" } },
        { status: 404 },
      );
    }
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

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const denied = await requireAdmin();
  if (denied) return denied;
  const { id } = await context.params;
  const ok = await deletePlan(id);
  if (!ok) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "Plan not found" } },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, data: { deletedPlanId: id } });
}
