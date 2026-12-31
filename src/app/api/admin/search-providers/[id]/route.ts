/**
 * app/api/admin/search-providers/[id]/route.ts
 *
 *   GET     → one backend
 *   PATCH   → edit it (a blank apiKey keeps the stored one)
 *   DELETE  → remove it
 */
import { SearchProviderUpdateSchema } from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import {
  deleteSearchProvider,
  getSearchProviderById,
  SearchProviderValidationError,
  toPublicSearchProvider,
  updateSearchProvider,
} from "@/lib/db/search-providers";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const provider = await getSearchProviderById(params.id);
    if (!provider) {
      return fail("not_found", "Search provider not found", 404);
    }
    return ok({ provider: toPublicSearchProvider(provider) });
  },
});

export const PATCH = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req, params }) => {
    const data = await readBody(req, SearchProviderUpdateSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) =>
        error.issues.map((issue) => issue.message).join("; ") || "invalid body",
    });

    try {
      const provider = await updateSearchProvider(params.id, data);
      if (!provider) {
        return fail("not_found", "Search provider not found", 404);
      }
      return ok({ provider: toPublicSearchProvider(provider) });
    } catch (err) {
      if (err instanceof SearchProviderValidationError) {
        return fail("bad_request", err.issues.join("; "), 400);
      }
      throw err;
    }
  },
});

export const DELETE = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const removed = await deleteSearchProvider(params.id);
    if (!removed) {
      return fail("not_found", "Search provider not found", 404);
    }
    return ok({ deletedProviderId: params.id });
  },
});
