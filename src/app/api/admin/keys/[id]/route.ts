/**
 * app/api/admin/keys/[id]/route.ts
 *
 * GET    /api/admin/keys/[id]
 * PATCH  /api/admin/keys/[id]  body: { label?, expiresAt?, allowedModels?, enabled? }
 * DELETE /api/admin/keys/[id]
 */
import { ApiKeyDtoSchema, ApiKeyUpdateSchema } from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { updateApiKey, deleteApiKey, getApiKeyById } from "@/lib/db/keys";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const key = await getApiKeyById(params.id);
    if (!key) {
      return fail("not_found", "API key not found", 404);
    }
    return ok({ key: ApiKeyDtoSchema.parse(key) });
  },
});

export const PATCH = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req, params }) => {
    const data = await readBody(req, ApiKeyUpdateSchema, {
      badJsonMessage: "Invalid JSON",
      badRequestMessage: (error) => error.message,
    });

    // Enforce label constraints at route layer before they reach ApiKeySchema.parse() → 500
    if (data.label !== undefined) {
      const trimmed = data.label.trim();
      if (trimmed.length < 1 || trimmed.length > 64) {
        return fail("bad_request", "label must be 1–64 characters after trimming", 400);
      }
      data.label = trimmed;
    }

    let updated;
    try {
      updated = await updateApiKey(params.id, data);
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        return fail("bad_request", "Invalid key data", 400);
      }
      throw err;
    }
    if (!updated) {
      return fail("not_found", "API key not found", 404);
    }
    return ok({ key: ApiKeyDtoSchema.parse(updated) });
  },
});

export const DELETE = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const removed = await deleteApiKey(params.id);
    if (!removed) {
      return fail("not_found", "API key not found", 404);
    }
    return ok({ deletedKeyId: params.id });
  },
});
