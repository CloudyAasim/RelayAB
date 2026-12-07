/**
 * app/api/admin/groups/default/route.ts
 *
 *   GET → { defaultGroupId } — the group a new account lands in
 *   PUT → set or clear it (body: { groupId: string | null })
 *
 * Kept apart from `/groups/[id]` so "the default" is not addressable as if it
 * were a group id, and so the admin page can read the setting without loading
 * the whole list.
 */
import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { getDefaultGroupId, GroupNotFoundError, setDefaultGroupId } from "@/lib/db/groups";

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

const PutSchema = z.object({
  groupId: z.string().nullable(),
});

export async function GET(): Promise<Response> {
  const denied = await requireAdmin();
  if (denied) return denied;

  return NextResponse.json({ ok: true, data: { defaultGroupId: await getDefaultGroupId() } });
}

export async function PUT(req: Request): Promise<Response> {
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

  const parsed = PutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "bad_request",
          message: parsed.error.issues.map((issue) => issue.message).join("; ") || "invalid body",
        },
      },
      { status: 400 },
    );
  }

  try {
    await setDefaultGroupId(parsed.data.groupId);
  } catch (err) {
    if (err instanceof GroupNotFoundError) {
      return NextResponse.json(
        { ok: false, error: { code: "group_not_found", message: err.message } },
        { status: 404 },
      );
    }
    throw err;
  }

  return NextResponse.json({ ok: true, data: { defaultGroupId: parsed.data.groupId } });
}
