/**
 * app/api/user/profile/route.ts
 *
 * GET   /api/user/profile — the signed-in account public profile.
 * PATCH /api/user/profile — self-service profile update.
 *
 * Body: { displayName?: string, timezone?: "utc" | "shanghai" }
 *
 * Only fields a user is allowed to change about themselves live here. Role,
 * quota, `allowedModels` and `disabled` are admin-controlled policy and stay
 * behind /api/admin/users.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser, getSession } from "@/lib/auth/session";
import { getUserById, updateUser } from "@/lib/db/users";
import { realtimeModelChoiceProblem } from "@/lib/realtime/preferences";
import { toPublicUser, TimezoneSchema } from "@/lib/db/types";

const BodySchema = z
  .object({
    // Matches UserSchema's displayName bounds so a value accepted here can never
    // fail validation on the way into Redis.
    displayName: z
      .string()
      .trim()
      .min(1, "Display name is required")
      .max(64, "Display name must be 64 characters or fewer")
      .optional(),
    timezone: TimezoneSchema.optional(),
    /**
     * Preferred Realtime model. Null/empty follows the admin default. Only a
     * chat model the account may call can be selected.
     */
    realtimeModel: z.string().max(200).nullable().optional(),
  })
  .refine(
    (value) =>
      value.displayName !== undefined ||
      value.timezone !== undefined ||
      value.realtimeModel !== undefined,
    { message: "Nothing to update" },
  );

export async function GET(): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }
  const full = await getUserById(me.id);
  if (!full) {
    return NextResponse.json(
      { ok: false, error: { code: "user_not_found", message: "User no longer exists" } },
      { status: 404 },
    );
  }
  return NextResponse.json({ ok: true, data: { user: toPublicUser(full) } });
}

export async function PATCH(req: Request): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "bad_json", message: "Invalid JSON body" } },
      { status: 400 },
    );
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "bad_request", message: parsed.error.message } },
      { status: 400 },
    );
  }

  let realtimeModel: string | null | undefined;
  if (parsed.data.realtimeModel !== undefined) {
    const wanted = parsed.data.realtimeModel?.trim() ?? "";
    if (wanted) {
      const full = await getUserById(me.id);
      if (!full) {
        return NextResponse.json(
          { ok: false, error: { code: "user_not_found", message: "User no longer exists" } },
          { status: 404 },
        );
      }
      const problem = realtimeModelChoiceProblem(wanted, full);
      if (problem) {
        return NextResponse.json(
          { ok: false, error: { code: problem.code, message: problem.message } },
          { status: problem.status },
        );
      }
      realtimeModel = wanted;
    } else {
      realtimeModel = null;
    }
  }

  const updated = await updateUser(me.id, {
    displayName: parsed.data.displayName,
    timezone: parsed.data.timezone,
    ...(realtimeModel !== undefined ? { realtimeModel } : {}),
  });
  if (!updated) {
    return NextResponse.json(
      { ok: false, error: { code: "user_not_found", message: "User no longer exists" } },
      { status: 404 },
    );
  }

  // Refresh the cached copy in the session cookie, otherwise the shell keeps
  // rendering the old name until the next login. (Timezone is read straight
  // from the record on every request, so it needs no cookie refresh.)
  if (parsed.data.displayName !== undefined) {
    const session = await getSession();
    session.displayName = updated.displayName;
    await session.save();
  }

  return NextResponse.json({ ok: true, data: { user: toPublicUser(updated) } });
}
