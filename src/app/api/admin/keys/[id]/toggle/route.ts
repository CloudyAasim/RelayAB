/**
 * app/api/admin/keys/[id]/toggle/route.ts
 *
 * POST /api/admin/keys/[id]/toggle  body: { enabled?: boolean, forceDisabled?: boolean }
 *
 * Quick endpoint for enabling/disabling a key and force-disabling by admin.
 */
import { ApiKeyDtoSchema, ApiKeyToggleSchema } from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { updateApiKey } from "@/lib/db/keys";

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req, params }) => {
    const data = await readBody(req, ApiKeyToggleSchema, {
      badJsonMessage: "Invalid JSON",
      badRequestMessage: "Invalid request body",
    });

    if (data.enabled === undefined && data.forceDisabled === undefined) {
      return fail(
        "bad_request",
        "At least one of enabled or forceDisabled is required",
        400,
      );
    }

    const updated = await updateApiKey(params.id, {
      enabled: data.enabled,
      forceDisabled: data.forceDisabled,
    });
    if (!updated) {
      return fail("not_found", "API key not found", 404);
    }
    return ok({ key: ApiKeyDtoSchema.parse(updated) });
  },
});
