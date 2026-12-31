/**
 * POST /api/admin/providers/probe
 *
 * Probe endpoint for testing provider connection and fetching models
 * before creating a provider. This doesn't require an existing provider.
 *
 * Body: { baseUrl, apiKey, path? }
 *
 * `kind` is still accepted and is deliberately ignored: the client sends it, and
 * it used to decide whether this route would even ask. It decides nothing now.
 */
import { defineRoute, fail, ok, readJson } from "@/lib/http/api";
import { callUpstream, extractModelEntries, type UpstreamKeyCarrier } from "@/lib/providers/upstream";

export const dynamic = "force-dynamic";

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const body = (await readJson(req, "Invalid JSON")) as {
      baseUrl?: string;
      apiKey?: string;
      kind?: string;
      path?: string;
      /**
       * How the vendor wants its key.
       *
       * Sent by the editor because the editor knows the row's routing, and
       * Google's API refuses a `Bearer`-only request. Absent means `Bearer`,
       * which is what every vendor but Google's wants.
       */
      keyCarrier?: UpstreamKeyCarrier;
    };

    if (!body.baseUrl) {
      return fail("missing_baseUrl", "baseUrl is required", 400);
    }
    if (!body.apiKey) {
      return fail("missing_apiKey", "apiKey is required", 400);
    }

    const { encryptSecret } = await import("@/lib/crypto/secrets");
    const encryptedKey = encryptSecret(body.apiKey);

    const CANDIDATE_PATHS = ["/v1/models", "/models"];
    let path = body.path;
    if (!path) {
      let attempted: Array<{ path: string; status: number; error?: string }> = [];
      let fetched: { models: unknown[]; usedPath: string } | null = null;

      for (const candidate of CANDIDATE_PATHS) {
        const result = await callUpstream({
          baseUrl: body.baseUrl,
          encryptedApiKey: encryptedKey,
          path: candidate,
          ...(body.keyCarrier ? { keyCarrier: body.keyCarrier } : {}),
        });
        if (!result.ok) {
          attempted.push({
            path: candidate,
            status: result.status,
            ...(result.error ? { error: result.error } : {}),
          });
          continue;
        }
        const models = extractModelEntries(result.body);
        if (models.length > 0) {
          fetched = { models, usedPath: candidate };
          break;
        }
        attempted.push({ path: candidate, status: result.status });
      }

      if (!fetched) {
        return ok({
          reachable: false,
          status: attempted[attempted.length - 1]?.status ?? 0,
          latencyMs: 0,
          models: [],
          attempted,
          notice:
            "这个上游的模型列表没取到。已尝试：" +
            attempted.map((a) => `${a.path} → HTTP ${a.status}`).join("、") +
            "。可以在「路径」里直接填它的模型列表地址，或者手动添加模型。",
        });
      }

      return ok({
        reachable: true,
        status: 200,
        latencyMs: 0,
        path: fetched.usedPath,
        models: fetched.models,
      });
    }

    const result = await callUpstream({
      baseUrl: body.baseUrl,
      encryptedApiKey: encryptedKey,
      path,
      ...(body.keyCarrier ? { keyCarrier: body.keyCarrier } : {}),
    });

    if (!result.ok) {
      return ok({
        reachable: false,
        status: result.status,
        latencyMs: result.latencyMs,
        models: [],
        detail: result.error ?? `Upstream returned HTTP ${result.status}`,
      });
    }

    const entries = extractModelEntries(result.body);
    return ok({
      reachable: true,
      status: result.status,
      latencyMs: result.latencyMs,
      path,
      models: entries,
    });
  },
});
