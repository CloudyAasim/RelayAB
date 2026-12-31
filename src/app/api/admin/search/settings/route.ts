/**
 * app/api/admin/search/settings/route.ts
 *
 *   GET /api/admin/search/settings   → current configuration
 *   PUT /api/admin/search/settings   → set the environment fallback's price
 *
 * There is no on/off switch here any more: the provider rows own that state.
 * What is left is the price of the environment fallback, which is the path a
 * deployment uses before it has any provider row at all.
 */
import { SearchSettingsUpdateSchema } from "@/lib/api/contracts/admin";
import { defineRoute, ok, readBody } from "@/lib/http/api";
import { getSettings, updateSettings } from "@/lib/db/settings";
import { loadSearchConfig } from "@/lib/search/config";
import { MAX_SEARCH_RESULTS } from "@/lib/assistant/web-search";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async () => {
    const settings = await getSettings();
    const config = await loadSearchConfig(settings);
    return ok({
      config,
      stored: {
        creditsPerCall: settings.searchCreditsPerCall ?? null,
        defaultServiceId: settings.searchDefaultServiceId ?? null,
      },
      maxResults: MAX_SEARCH_RESULTS,
    });
  },
});

export const PUT = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const data = await readBody(req, SearchSettingsUpdateSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) =>
        error.issues.map((issue) => issue.message).join("; ") || "invalid body",
    });

    const settings = await updateSettings({
      ...(data.creditsPerCall !== undefined
        ? { searchCreditsPerCall: data.creditsPerCall }
        : {}),
      ...(data.defaultServiceId !== undefined
        ? { searchDefaultServiceId: data.defaultServiceId ?? "" }
        : {}),
    });
    return ok({
      config: await loadSearchConfig(settings),
      stored: {
        creditsPerCall: settings.searchCreditsPerCall ?? null,
        defaultServiceId: settings.searchDefaultServiceId ?? null,
      },
    });
  },
});
