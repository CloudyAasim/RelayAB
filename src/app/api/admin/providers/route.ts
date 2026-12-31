/**
 * app/api/admin/providers/route.ts
 *
 * GET  /api/admin/providers
 * POST /api/admin/providers  body: { name, kind, baseUrl?, apiKey, modelMapping?, modelConfigs?, enabled?, priority? }
 */
import { ProviderCreateSchema } from "@/lib/api/contracts/admin";
import { defineRoute, ok, readBody } from "@/lib/http/api";
import { createProvider, listProviders } from "@/lib/db/providers";
import { toPublicProvider } from "@/lib/db/types";

export { ProviderCreateSchema as PostSchema };

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async () => {
    const providers = await listProviders();
    return ok({ providers: providers.map(toPublicProvider) });
  },
});

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const data = await readBody(req, ProviderCreateSchema, {
      badJsonMessage: "Invalid JSON in request body",
      badRequestMessage: (error) => error.message,
    });

    const provider = await createProvider({
      name: data.name,
      kind: data.kind,
      baseUrl: data.baseUrl ?? null,
      apiKey: data.apiKey,
      modelMapping: data.modelMapping ?? {},
      modelConfigs: data.modelConfigs ?? {},
      enabled: data.enabled ?? true,
      priority: data.priority ?? 1,
      headers: data.headers,
      anthropicBaseUrl: data.anthropicBaseUrl ?? null,
      textSpecs: data.textSpecs ?? [],
      surfaceRoutes: data.surfaceRoutes,
      protocolMode: data.protocolMode ?? "passthrough",
      upstreamDialects: data.upstreamDialects,
    });
    return ok({ provider: toPublicProvider(provider) });
  },
});
