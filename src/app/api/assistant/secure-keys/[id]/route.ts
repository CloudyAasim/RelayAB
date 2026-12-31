/**
 * app/api/assistant/secure-keys/[id]/route.ts
 *
 *   GET    /api/assistant/secure-keys/:id → metadata only (never the secret)
 *   POST   /api/assistant/secure-keys/:id → { secret } store the typed key, encrypted
 *   DELETE /api/assistant/secure-keys/:id → cancel and destroy the slot
 */
import { AssistantSecureKeyInputSchema } from "@/lib/api/contracts/assistant";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import {
  destroySecureKey,
  getSecureKey,
  isSecureKeyExpired,
  storeSecureKeySecret,
  toPublicSecureKey,
} from "@/lib/db/assistant-secure-keys";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "admin",
  handler: async ({ params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const key = await getSecureKey(params.id, me.id);
    if (!key || isSecureKeyExpired(key)) {
      if (key) await destroySecureKey(params.id, me.id);
      return fail("not_found", "安全密钥请求不存在或已过期", 404);
    }
    return ok({ key: toPublicSecureKey(key) });
  },
});

export const POST = defineRoute({
  auth: "admin",
  handler: async ({ req, params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);

    const parsed = await readBody(req, AssistantSecureKeyInputSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: "密钥不能为空",
    });

    const stored = await storeSecureKeySecret({
      id: params.id,
      userId: me.id,
      secret: parsed.secret,
    });
    if (!stored.ok) {
      const status =
        stored.code === "not_found"
          ? 404
          : stored.code === "expired"
            ? 410
            : stored.code === "empty_secret" || stored.code === "too_long"
              ? 400
              : 400;
      return fail(stored.code, stored.message, status);
    }
    return ok({ key: toPublicSecureKey(stored.value) });
  },
});

export const DELETE = defineRoute({
  auth: "admin",
  handler: async ({ params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const removed = await destroySecureKey(params.id, me.id);
    if (!removed) {
      return fail("not_found", "安全密钥请求不存在", 404);
    }
    return ok({ deleted: true });
  },
});