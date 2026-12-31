/**
 * app/api/me/usage/route.ts
 *
 * GET /api/me/usage?range=today|7d|30d|90d|all|custom&from=&to=&tzOffset=
 *
 * Usage report scoped to the signed-in account (all of their keys). Same
 * shape as `/api/admin/usage` minus the per-user breakdown.
 */
import { defineRoute, fail, ok } from "@/lib/http/api";
import { listApiKeyIdsForUsage } from "@/lib/db/keys";
import { loadUsageReportCached } from "@/lib/usage/load";
import { parseTzOffset, rangeToJson, resolveRange } from "@/lib/usage/report";

export const GET = defineRoute({
  auth: "user",
  handler: async ({ req, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const url = new URL(req.url);
    const tzOffsetMinutes = parseTzOffset(url.searchParams.get("tzOffset"));
    const range = resolveRange({
      key: url.searchParams.get("range") ?? "all",
      from: url.searchParams.get("from"),
      to: url.searchParams.get("to"),
      tzOffsetMinutes,
    });

    // Every key this account's balance can be charged through, not the subset
    // the account is allowed to use: the assistant credential is deliberately
    // hidden from `listApiKeysByUser`, but the calls it makes are billed to
    // this user and belong in this report.
    const keyIds = await listApiKeyIdsForUsage(me.id);

    const report = await loadUsageReportCached({
      keyIds,
      tzOffsetMinutes,
      range,
    });

    return ok({
      range: rangeToJson(report.range),
      summary: report.summary,
      series: report.series,
      byKey: report.byKey,
      byModel: report.byModel,
      byProvider: report.byProvider,
      // A subset of the figures above, for the web-search card. Not additive.
      webSearch: report.webSearch,
    });
  },
});