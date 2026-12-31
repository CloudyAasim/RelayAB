/**
 * POST /api/admin/providers/[id]/test
 *
 * Probe the stored provider's key against its own model-list endpoint.
 * The probe verdict lives in data; auth/not-found failures use the common
 * failure envelope.
 */
import { ApiError, defineRoute, ok } from "@/lib/http/api";
import { getProviderById } from "@/lib/db/providers";
import { routesOf, keyCarrierOfRoutes, modelListPathOf } from "@/lib/protocol/surface-routes";
import { callUpstream } from "@/lib/providers/upstream";

export const dynamic = "force-dynamic";

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const provider = await getProviderById(params.id);
    if (!provider) throw new ApiError("not_found", "Provider not found", 404);

    const routes = routesOf(provider);
    const listPath = modelListPathOf(routes);
    const probe = await callUpstream({
      baseUrl: provider.baseUrl ?? "",
      encryptedApiKey: provider.encryptedApiKey,
      path: listPath,
      keyCarrier: keyCarrierOfRoutes(routes),
      timeoutMs: 6000,
    });

    return ok({
      method: `GET ${listPath}`,
      reachable: probe.ok,
      httpStatus: probe.status,
      latencyMs: probe.latencyMs,
      ...(probe.ok ? {} : { detail: probe.error ?? `HTTP ${probe.status}` }),
    });
  },
});
