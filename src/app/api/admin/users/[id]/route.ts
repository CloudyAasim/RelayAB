/**
 * app/api/admin/users/[id]/route.ts
 *
 * GET    /api/admin/users/[id]
 * PATCH  /api/admin/users/[id]  body: { displayName?, role?, quotaType?, quotaLimit?, quotaUsed?, maxActiveKeys?, allowedModels?, allowedSearchProviders?, allowedPlans? }
 * DELETE /api/admin/users/[id]
 */
import { UserDtoSchema, UserUpdateSchema } from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { GroupNotFoundError } from "@/lib/db/groups";
import { deleteApiKeysByUser } from "@/lib/db/keys";
import { deleteUser, getUserById, updateUser } from "@/lib/db/users";
import { toPublicUser } from "@/lib/db/types";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const user = await getUserById(params.id);
    if (!user) {
      return fail("not_found", "User not found", 404);
    }
    return ok({ user: UserDtoSchema.parse(toPublicUser(user)) });
  },
});

export const PATCH = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req, params }) => {
    const data = await readBody(req, UserUpdateSchema, {
      badJsonMessage: "Invalid JSON",
      // Keep the legacy display-name sentence while schema validation now
      // returns the field-level locations as well.
      badRequestMessage: (error) =>
        error.issues.some((issue) => issue.path[0] === "displayName")
          ? "displayName must be 1–64 characters after trimming"
          : error.message,
    });

    let updated;
    try {
      updated = await updateUser(params.id, data);
    } catch (err) {
      if (err instanceof GroupNotFoundError) {
        return fail("group_not_found", err.message, 404);
      }
      if (err instanceof Error && err.name === "ZodError") {
        return fail("bad_request", "Invalid user data", 400);
      }
      throw err;
    }
    if (!updated) {
      return fail("not_found", "User not found", 404);
    }
    return ok({ user: UserDtoSchema.parse(toPublicUser(updated)) });
  },
});

export const DELETE = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ user: actor, params }) => {
    const user = await getUserById(params.id);
    if (!user) {
      return fail("not_found", "User not found", 404);
    }
    if (user.id === actor?.id) {
      return fail("self_delete", "Cannot delete your own account", 400);
    }

    // Cascade: delete all keys, then the user.
    const keysRemoved = await deleteApiKeysByUser(user.id);
    await deleteUser(user.id);
    return ok({ deletedUserId: params.id, keysRemoved });
  },
});
