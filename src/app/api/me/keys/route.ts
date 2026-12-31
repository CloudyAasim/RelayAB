/**
 * app/api/me/keys/route.ts
 *
 * Self-service API for an authenticated regular user.
 *
 *   GET  /api/me/keys
 *     List the current user's API keys.
 *
 *   POST /api/me/keys
 *     Body: { label: string, expiresAt?: string|null, allowedModels?: string[] }
 *     Create a new key. The returned plaintext key is shown exactly ONCE.
 */
import { UserApiKeyCreateSchema } from "@/lib/api/contracts/me";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { getUserById } from "@/lib/db/users";
import {
  createApiKey,
  listApiKeysByUser,
  ApiKeyNotFoundError,
} from "@/lib/db/keys";

export const GET = defineRoute({
  auth: "user",
  handler: async ({ user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const { keys } = await listApiKeysByUser(me.id, { limit: 200, excludePlanKeys: true });
    return ok({ keys });
  },
});

export const POST = defineRoute({
  auth: "user",
  handler: async ({ req, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    // Pull the full user record so we can apply the allocation limits.
    const fullUser = await getUserById(me.id);
    if (!fullUser) {
      return fail("user_not_found", "User no longer exists", 404);
    }

    const parsed = await readBody(req, UserApiKeyCreateSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) => error.issues[0]?.message ?? "Invalid input",
    });

    // Enforce maxActiveKeys (only if admin set a non-zero cap).
    if (fullUser.maxActiveKeys > 0) {
      const { keys } = await listApiKeysByUser(me.id, { limit: 200, excludePlanKeys: true });
      const active = keys.filter((key) => key.enabled).length;
      if (active >= fullUser.maxActiveKeys) {
        return fail(
          "max_keys_reached",
          `You have reached the limit of ${fullUser.maxActiveKeys} active keys. Disable or delete one before creating another.`,
          403,
        );
      }
    }

    try {
      const result = await createApiKey({
        userId: me.id,
        label: parsed.label,
        expiresAt: parsed.expiresAt ?? null,
        // Keys start with no extra narrowing; the owner's whitelist still
        // applies at request time, so the effective permission is unchanged.
        allowedModels: parsed.allowedModels ?? [],
      });
      return ok({ key: result.key, plainKey: result.plainKey });
    } catch (err) {
      if (err instanceof ApiKeyNotFoundError) {
        return fail("not_found", err.message, 404);
      }
      // Unknown create failures can contain database or driver detail. Let the
      // shared error boundary return the sanitized 500 envelope.
      throw err;
    }
  },
});