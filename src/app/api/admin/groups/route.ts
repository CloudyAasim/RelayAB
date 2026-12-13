/**
 * app/api/admin/groups/route.ts
 *
 *   GET  /api/admin/groups   → every group plus its member count
 *   POST /api/admin/groups   → create one
 *
 * Admin-only. Counts come from the same grouped query the admin page uses, so
 * the list API and the rendered list cannot disagree about how many accounts a
 * group holds.
 */
import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import {
  createGroup,
  GroupNameConflictError,
  groupMemberCounts,
  listGroups,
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

// Access scope only. Quota and the key cap are account resources, never group fields.
// On the two nullable fields, `null` = unrestricted and `[]` = nothing — the
// admin UI sends null to mean "no restriction", and the schema must not eat it.
// Omitting them is not a third meaning: `createGroup` turns an absent field
// into `[]`, so a request that names no scope grants none.
const ScopeFields = {
  allowedModels: z.array(z.string()).nullable().optional(),
  allowedSearchProviders: z.array(z.string()).nullable().optional(),
  allowedPlans: z.array(z.string()).optional(),
};

const CreateSchema = z.object({
  name: z.string().trim().min(1).max(64),
  description: z.string().max(500).nullable().optional(),
  ...ScopeFields,
});

export async function GET(): Promise<Response> {
  const denied = await requireAdmin();
  if (denied) return denied;

  const [groups, counts] = await Promise.all([listGroups(), groupMemberCounts()]);
  return NextResponse.json({
    ok: true,
    data: {
      groups: groups.map((group) => ({ ...group, memberCount: counts.get(group.id) ?? 0 })),
    },
  });
}

export async function POST(req: Request): Promise<Response> {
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

  const parsed = CreateSchema.safeParse(body);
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
    const group = await createGroup(parsed.data);
    return NextResponse.json({ ok: true, data: { group: { ...group, memberCount: 0 } } });
  } catch (err) {
    if (err instanceof GroupNameConflictError) {
      return NextResponse.json(
        { ok: false, error: { code: "name_conflict", message: err.message } },
        { status: 409 },
      );
    }
    throw err;
  }
}
