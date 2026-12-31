/**
 * app/api/admin/media-providers/[id]/route.ts
 *
 * GET    /api/admin/media-providers/[id]
 * PATCH  /api/admin/media-providers/[id]  → edit fields and/or replace specs
 * DELETE /api/admin/media-providers/[id]
 */
import { defineRoute, fail, ok, readJson } from "@/lib/http/api";
import {
  deleteMediaProvider,
  getMediaProviderById,
  toPublicMediaProvider,
  updateMediaProvider,
  MediaProviderValidationError,
} from "@/lib/db/media-providers";
import { validateMediaSpecs, type MediaProvider } from "@/lib/media/spec";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const provider = await getMediaProviderById(params.id);
    if (!provider) {
      return fail("not_found", "Provider not found", 404);
    }
    return ok({ provider: toPublicMediaProvider(provider) });
  },
});

export const PATCH = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req, params }) => {
    const parsed = await readJson(req, "Invalid JSON body");
    const body = (parsed ?? {}) as Record<string, unknown>;

    let specWarnings: string[] = [];
    if (body.mode !== "preset" && Array.isArray(body.specs)) {
      const { errors: issues, warnings } = validateMediaSpecs(body.specs);
      specWarnings = warnings;
      if (issues.length > 0) {
        return fail("bad_request", issues.join(" | "), 400);
      }
    }

    try {
      const provider = await updateMediaProvider(params.id, {
        ...(typeof body.name === "string" ? { name: body.name.trim() } : {}),
        ...(typeof body.baseUrl === "string" ? { baseUrl: body.baseUrl.trim() } : {}),
        ...(typeof body.apiKey === "string" && body.apiKey ? { apiKey: body.apiKey } : {}),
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
      if (!provider) {
        return fail("not_found", "Provider not found", 404);
      }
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

export const DELETE = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const removed = await deleteMediaProvider(params.id);
    if (!removed) {
      return fail("not_found", "Provider not found", 404);
    }
    return ok({ deletedProviderId: params.id });
  },
});
