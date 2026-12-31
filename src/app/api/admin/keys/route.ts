/**
 * app/api/admin/keys/route.ts
 *
 * GET  /api/admin/keys?userId=&enabledOnly=
 * POST /api/admin/keys  body: { userId, label, expiresAt?, allowedModels? }
 */
import {
  ApiKeyCreateSchema,
  ApiKeyDtoSchema,
  ApiKeyWithPlaintextSchema,
} from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { createApiKey, listAllApiKeys, listApiKeysByUser } from "@/lib/db/keys";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const url = new URL(req.url);
    const userId = url.searchParams.get("userId") ?? undefined;
    const enabledOnly = url.searchParams.get("enabledOnly") === "true";

    const keys = userId
      ? (await listApiKeysByUser(userId, { excludePlanKeys: true })).keys.filter(
          (key) => !enabledOnly || key.enabled,
        )
      : await listAllApiKeys({ enabledOnly, excludePlanKeys: true });

    return ok({ keys: keys.map((key) => ApiKeyDtoSchema.parse(key)) });
  },
});

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const data = await readBody(req, ApiKeyCreateSchema, {
      badJsonMessage: "Invalid JSON",
      badRequestMessage: (error) => error.message,
    });

    const result = await createApiKey({
      userId: data.userId,
      label: data.label,
      expiresAt: data.expiresAt ?? null,
      allowedModels: data.allowedModels ?? [],
    });
    const { key, plainKey } = ApiKeyWithPlaintextSchema.parse(result);
    return ok({ key, plainKey });
  },
});
