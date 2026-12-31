/**
 * app/api/admin/media-providers/route.ts
 *
 * GET  /api/admin/media-providers  → list (API key never included)
 * POST /api/admin/media-providers  → create a provider and its specs
 *
 * This is the whole point of the media adapter protocol: a new vendor is a new
 * row here, written as JSON. No code change, no redeploy.
 */
import { defineRoute, fail, ok, readJson } from "@/lib/http/api";
import {
  createMediaProvider,
  listMediaProviders,
  toPublicMediaProvider,
  MediaProviderValidationError,
} from "@/lib/db/media-providers";
import { validateMediaSpecs, type MediaProvider } from "@/lib/media/spec";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async () => {
    const providers = await listMediaProviders();
    return ok({ providers: providers.map(toPublicMediaProvider) });
  },
});

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const parsed = await readJson(req, "Invalid JSON body");
    const body = (parsed ?? {}) as Record<string, unknown>;

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const baseUrl = typeof body.baseUrl === "string" ? body.baseUrl.trim() : "";
    const apiKey = typeof body.apiKey === "string" ? body.apiKey : "";
    if (!name || !baseUrl || !apiKey) {
      return fail("bad_request", "name, baseUrl and apiKey are required", 400);
    }

    const mode = typeof body.mode === "string" ? body.mode : "custom";
    // Dry-run custom specs so a typo is reported here rather than on a live
    // call. Preset mode derives its specs from the template; passthrough ignores
    // them.
    const { errors: specIssues, warnings: specWarnings } =
      mode === "custom" ? validateMediaSpecs(body.specs) : { errors: [], warnings: [] };
    if (specIssues.length > 0) {
      return fail("bad_request", specIssues.join(" | "), 400);
    }

    try {
      const provider = await createMediaProvider({
        name,
        baseUrl,
        apiKey,
        ...(typeof body.enabled === "boolean" ? { enabled: body.enabled } : {}),
        ...(typeof body.priority === "number" ? { priority: body.priority } : {}),
        ...(typeof body.mode === "string" ? { mode: body.mode as MediaProvider["mode"] } : {}),
        ...(typeof body.presetId === "string" ? { presetId: body.presetId } : {}),
        ...(Array.isArray(body.passthroughPaths)
          ? {
              passthroughPaths: body.passthroughPaths.filter(
                (value): value is string => typeof value === "string",
              ),
            }
          : {}),
        ...(body.models ? { models: body.models as never } : {}),
        ...(Array.isArray(body.specs) ? { specs: body.specs } : {}),
      });
      return ok(
        { provider: toPublicMediaProvider(provider) },
        undefined,
        specWarnings.length > 0 ? { warnings: specWarnings } : undefined,
      );
    } catch (err) {
      if (err instanceof MediaProviderValidationError) {
        return fail("bad_request", err.issues.join(" | "), 400);
      }
      throw err;
    }
  },
});
