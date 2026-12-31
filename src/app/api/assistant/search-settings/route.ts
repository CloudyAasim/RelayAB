/**
 * app/api/assistant/search-settings/route.ts
 *
 *   POST /api/assistant/search-settings → try the caller's own search service
 *
 * Nothing is saved and nothing is charged. The address is used exactly as it
 * was typed, and the caller's key pays their vendor.
 */
import { AssistantSearchSettingsInputSchema } from "@/lib/api/contracts/assistant";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { createSearchBackend } from "@/lib/assistant/web-search";
import { executeSearchWithReport } from "@/lib/search/engine";
import { OPENAI_COMPATIBLE_TEMPLATE } from "@/lib/search/templates";
import { getSiteBrand } from "@/lib/site";

export const dynamic = "force-dynamic";

export const POST = defineRoute({
  auth: "user",
  handler: async ({ req, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);

    const parsed = await readBody(req, AssistantSearchSettingsInputSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) => error.issues[0]?.message ?? "参数不合法",
    });

    const backend = createSearchBackend({
      spec: OPENAI_COMPATIBLE_TEMPLATE.spec,
      baseUrl: parsed.baseUrl,
      ...(parsed.apiKey?.trim() ? { apiKey: parsed.apiKey.trim() } : {}),
      source: "user",
      publicOnly: true,
      usageProviderId: `user:${me.id}`,
      describe: "自己的搜索服务",
    });
    if (!backend) {
      return fail(
        "bad_request",
        "这个地址不是一个可用的 http(s) 接口地址。",
        400,
      );
    }

    const started = Date.now();
    try {
      const brand = await getSiteBrand();
      const report = await executeSearchWithReport(
        OPENAI_COMPATIBLE_TEMPLATE.spec,
        parsed.baseUrl,
        {
          query: parsed.query ?? `${brand.name} 搜索连通性测试`,
          limit: 3,
          displayName: "自己的搜索服务",
          ...(parsed.apiKey?.trim() ? { apiKey: parsed.apiKey.trim() } : {}),
          publicOnly: true,
        },
      );

      return ok({
        results: report.results,
        shapeOk: report.shapeOk,
        itemCount: report.itemCount,
        latencyMs: Date.now() - started,
        endpoint: parsed.baseUrl,
      });
    } catch (err) {
      return fail(
        "search_failed",
        err instanceof Error ? err.message : String(err),
        502,
      );
    }
  },
});