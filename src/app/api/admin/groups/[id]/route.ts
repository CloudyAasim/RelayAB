/**
 * app/api/admin/groups/[id]/route.ts
 *
 *   GET     → one group
 *   PATCH   → edit it; the new policy is pushed onto every member
 *   DELETE  → remove it, leaving members ungrouped with their current policy
 *
 * PATCH is a merge, so the toggle that only changes `allowedModels` does not
 * have to resend the quota or the name.
 */
import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import {
  deleteGroup,
  getGroupById,
  GroupNameConflictError,
  groupMemberCounts,
  updateGroup,
} from "@/lib/db/groups";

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

const PatchSchema = z.object({
  name: z.string().trim().min(1).max(64).optional(),
  description: z.string().max(500).nullable().optional(),
  quotaType: z.enum(["credits", "tokens"]).optional(),
  quotaLimit: z.number().int().nonnegative().optional(),
  maxActiveKeys: z.number().int().nonnegative().optional(),
  allowedModels: z.array(z.string()).optional(),
  allowedSearchProviders: z.array(z.string()).optional(),
  allowedPlans: z.array(z.string()).optional(),
});

function badRequest(message: string): NextResponse {
  return NextResponse.json({ ok: false, error: { code: "bad_request", message } }, { status: 400 });
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const denied = await requireAdmin();
  if (denied) return denied;

  const { id } = await context.params;
  const [group, counts] = await Promise.all([getGroupById(id), groupMemberCounts()]);
  if (!group) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "Group not found" } },
      { status: 404 },
    );
  }
  return NextResponse.json({
    ok: true,
    data: { group: { ...group, memberCount: counts.get(group.id) ?? 0 } },
  });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const denied = await requireAdmin();
  if (denied) return denied;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "bad_json", message: "Invalid JSON body" } },
      { status: 400 },
    );
  }

  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest(
      parsed.error.issues.map((issue) => issue.message).join("; ") || "invalid body",
    );
  }

  const { id } = await context.params;
  try {
    const group = await updateGroup(id, parsed.data);
    if (!group) {
      return NextResponse.json(
        { ok: false, error: { code: "not_found", message: "Group not found" } },
        { status: 404 },
      );
    }
    const counts = await groupMemberCounts();
    return NextResponse.json({
      ok: true,
      data: { group: { ...group, memberCount: counts.get(group.id) ?? 0 } },
    });
  } catch (err) {
    if (err instanceof GroupNameConflictError) {
      return NextResponse.json(
        { ok: false, error: { code: "name_conflict", message: err.message } },
        { status: 409 },
      );
    }
    if (err instanceof Error && err.name === "ZodError") {
      return badRequest("Invalid group data");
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
  const removed = await deleteGroup(id);
  if (!removed) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "Group not found" } },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, data: { deletedGroupId: id } });
}
