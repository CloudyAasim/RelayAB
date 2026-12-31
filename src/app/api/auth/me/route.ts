/**
 * app/api/auth/me/route.ts
 *
 * GET /api/auth/me — returns the currently authenticated user, or 401.
 */
import { defineRoute, fail, ok } from "@/lib/http/api";
import { getUserById } from "@/lib/db/users";
import { toPublicUser } from "@/lib/db/types";

export const GET = defineRoute({
  auth: "user",
  handler: async ({ user: sessionUser }) => {
    if (!sessionUser) return fail("unauthenticated", "Login required", 401);
    // Re-fetch from the database to pick up any updates since the session was
    // created. The shared auth layer has already rejected a deleted account.
    const user = await getUserById(sessionUser.id);
    if (!user) {
      return fail("user_not_found", "User no longer exists", 404);
    }

    return ok({ user: toPublicUser(user) });
  },
});