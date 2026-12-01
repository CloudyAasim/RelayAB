/**
 * app/api/admin/plans/route.ts
 *
 * GET  /api/admin/plans → list (the vendor key never leaves the server)
 * POST /api/admin/plans → create
 *
 * A plan is a credentialed upstream account, so the only things that describe
 * it are the base URL, the key, and where to read its remaining quota. There is
 * no spec to validate and no model table: nothing here is routed or priced by
 * RelayAB.
 */
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  createPlan,
  listPlans,
  PlanValidationError,
  toPublicPlan,
  type PlanUpstreamInput,
} from "@/lib/db/plans";
import type { PlanKind } from "@/lib/plans/types";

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

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const baseUrl = typeof body.baseUrl === "string" ? body.baseUrl.trim() : "";
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  if (!name || !baseUrl || !apiKey) {
    return NextResponse.json(
      {
        ok: false,
        error: { code: "bad_request", message: "name, baseUrl and apiKey are required" },
      },
      { status: 400 },
    );
  }

  try {
    const plan = await createPlan({
      name,
      baseUrl,
      apiKey,
      ...(typeof body.kind === "string" ? { kind: body.kind as PlanKind } : {}),
      ...(typeof body.enabled === "boolean" ? { enabled: body.enabled } : {}),
      ...(typeof body.priority === "number" ? { priority: body.priority } : {}),
      ...(typeof body.probePath === "string" ? { probePath: body.probePath } : {}),
      // Validated row by row in `createPlan`, so the shape is only checked here.
      ...(Array.isArray(body.upstreams)
        ? { upstreams: body.upstreams as PlanUpstreamInput[] }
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
