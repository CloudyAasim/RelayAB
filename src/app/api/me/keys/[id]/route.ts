/**
 * app/api/me/keys/[id]/route.ts
 *
 * Self-service update / delete of the current user's own API key.
 *
 *   GET    /api/me/keys/[id]
 *   PATCH  /api/me/keys/[id]  body: { label?, enabled?, expiresAt?, allowedModels? }
 *   DELETE /api/me/keys/[id]
 */
import { UserApiKeyUpdateSchema } from "@/lib/api/contracts/me";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { deleteApiKey, getApiKeyById, updateApiKey } from "@/lib/db/keys";

async function ownedKey(id: string, userId: string) {
  const key = await getApiKeyById(id);
  if (!key) return { key: null, response: fail("not_found", "API key not found", 404) };
  if (key.userId !== userId) {
    return {
      key: null,
      response: fail("forbidden", "You do not own this API key", 403),
    };
  }
  return { key, response: null };
}

export const GET = defineRoute({
  auth: "user",
  handler: async ({ params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const owned = await ownedKey(params.id, me.id);
    if (!owned.key) return owned.response!;
    return ok({ key: owned.key });
  },
});

export const PATCH = defineRoute({
  auth: "user",
  handler: async ({ req, params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const parsed = await readBody(req, UserApiKeyUpdateSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) => error.issues[0]?.message ?? "Invalid input",
    });

    const owned = await ownedKey(params.id, me.id);
    if (!owned.key) return owned.response!;

    // Prevent user from enabling a force-disabled key.
    if (parsed.enabled === true && owned.key.forceDisabled === true) {
      return fail(
        "key_force_disabled",
        "This key has been disabled by the administrator and cannot be enabled",
        403,
      );
    }

    const updated = await updateApiKey(params.id, parsed);
    if (!updated) {
      return fail("update_failed", "Could not update key", 500);
    }
    return ok({ key: updated });
  },
});

export const DELETE = defineRoute({
  auth: "user",
  handler: async ({ params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const owned = await ownedKey(params.id, me.id);
    if (!owned.key) return owned.response!;

    const removed = await deleteApiKey(params.id);
    if (!removed) {
      return fail("delete_failed", "Could not delete key", 500);
    }
    return ok({ deletedId: params.id });
  },
});