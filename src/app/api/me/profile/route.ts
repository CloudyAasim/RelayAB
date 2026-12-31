/**
 * app/api/me/profile/route.ts
 *
 * GET   /api/me/profile — the signed-in account public profile.
 * PATCH /api/me/profile — self-service profile update.
 *
 * Body: { displayName?: string, timezone?: string }
 *
 * Only fields a user is allowed to change about themselves live here. Role,
 * quota, `allowedModels` and `disabled` are admin-controlled policy and stay
 * behind /api/admin/users.
 */
import { ProfileUpdateSchema } from "@/lib/api/contracts/me";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { getSession } from "@/lib/auth/session";
import { getUserById, updateUser } from "@/lib/db/users";
import { toPublicUser } from "@/lib/db/types";

export const GET = defineRoute({
  auth: "user",
  handler: async ({ user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const full = await getUserById(me.id);
    if (!full) {
      return fail("user_not_found", "User no longer exists", 404);
    }
    return ok({ user: toPublicUser(full) });
  },
});

export const PATCH = defineRoute({
  auth: "user",
  handler: async ({ req, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const parsed = await readBody(req, ProfileUpdateSchema, {
      badJsonMessage: "Invalid JSON body",
      // Preserve the legacy aggregated Zod message while adding fieldErrors.
      badRequestMessage: (error) => error.message,
    });

    const updated = await updateUser(me.id, {
      displayName: parsed.displayName,
      timezone: parsed.timezone,
    });
    if (!updated) {
      return fail("user_not_found", "User no longer exists", 404);
    }

    // Refresh the cached copy in the session cookie, otherwise the shell keeps
    // rendering the old name until the next login. (Timezone is read straight
    // from the record on every request, so it needs no cookie refresh.)
    if (parsed.displayName !== undefined) {
      const session = await getSession();
      session.displayName = updated.displayName;
      await session.save();
    }

    return ok({ user: toPublicUser(updated) });
  },
});