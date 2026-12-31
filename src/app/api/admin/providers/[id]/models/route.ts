/**
 * GET/POST /api/admin/providers/[id]/models
 *
 * Fetch the stored provider's model list. Body may override baseUrl,
 * encryptedApiKey or path; absent fields use the stored provider.
 */
import { ApiError, defineRoute, ok, readJson } from "@/lib/http/api";
import { getProviderById } from "@/lib/db/providers";
import { routesOf, keyCarrierOfRoutes, modelListPathOf } from "@/lib/protocol/surface-routes";
import { callUpstream, extractModelEntries, decryptProviderKey } from "@/lib/providers/upstream";

export const dynamic = "force-dynamic";

async function handle({ req, params }: { req: Request; params: Record<string, string> }) {
  const provider = await getProviderById(params.id);
  if (!provider) throw new ApiError("not_found", "Provider not found", 404);

  let body: { baseUrl?: string; encryptedApiKey?: string; path?: string } = {};
  try {
    body = (await readJson(req, "Invalid JSON")) as typeof body;
  } catch {
    body = {};
  }

  const routes = routesOf(provider);
  const baseUrl = body.baseUrl ?? provider.baseUrl ?? "";
  const path = body.path ?? modelListPathOf(routes);
  const encryptedApiKey = body.encryptedApiKey ?? provider.encryptedApiKey;
  try {
    decryptProviderKey(encryptedApiKey);
  } catch {
    throw new ApiError("decrypt_failed", "Cannot decrypt API key", 500);
  }

  const result = await callUpstream({
    baseUrl,
    encryptedApiKey,
    path,
    keyCarrier: keyCarrierOfRoutes(routes),
  });
  if (!result.ok) {
    return ok({
      reachable: false,
      models: [],
      httpStatus: result.status,
      latencyMs: result.latencyMs,
      detail: result.error ?? `Upstream returned HTTP ${result.status}`,
    });
  }
  return ok({
    reachable: true,
    models: extractModelEntries(result.body),
    httpStatus: result.status,
    latencyMs: result.latencyMs,
  });
}

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: handle,
});
export const GET = POST;
