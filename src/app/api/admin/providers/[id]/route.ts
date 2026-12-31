/**
 * app/api/admin/providers/[id]/route.ts
 */
import { ProviderUpdateSchema } from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { deleteProvider, getProviderById, updateProvider } from "@/lib/db/providers";
import { toPublicProvider } from "@/lib/db/types";

export { ProviderUpdateSchema as PatchSchema };

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const provider = await getProviderById(params.id);
    if (!provider) {
      return fail("not_found", "Provider not found", 404);
    }
    return ok({ provider: toPublicProvider(provider) });
  },
});

export const PATCH = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req, params }) => {
    const data = await readBody(req, ProviderUpdateSchema, {
      badJsonMessage: "Invalid JSON",
      badRequestMessage: (error) => error.message,
    });

    const updated = await updateProvider(params.id, data);
    if (!updated) {
      return fail("not_found", "Provider not found", 404);
    }
    return ok({ provider: toPublicProvider(updated) });
  },
});

export const DELETE = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const removed = await deleteProvider(params.id);
    if (!removed) {
      return fail("not_found", "Provider not found", 404);
    }
    return ok({ deletedProviderId: params.id });
  },
});
