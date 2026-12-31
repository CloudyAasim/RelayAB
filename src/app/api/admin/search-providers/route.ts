/**
 * app/api/admin/search-providers/route.ts
 *
 *   GET  /api/admin/search-providers   → every stored backend
 *   POST /api/admin/search-providers   → add one
 */
import { SearchProviderCreateSchema } from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import {
  createSearchProvider,
  listSearchProviders,
  SearchProviderValidationError,
  toPublicSearchProvider,
} from "@/lib/db/search-providers";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async () => {
    const providers = await listSearchProviders();
    return ok({ providers: providers.map(toPublicSearchProvider) });
  },
});

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const data = await readBody(req, SearchProviderCreateSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) =>
        error.issues.map((issue) => issue.message).join("; ") || "invalid body",
    });

    try {
      const provider = await createSearchProvider(data);
      return ok({ provider: toPublicSearchProvider(provider) });
    } catch (err) {
      if (err instanceof SearchProviderValidationError) {
        return fail("bad_request", err.issues.join("; "), 400);
      }
      throw err;
    }
  },
});
