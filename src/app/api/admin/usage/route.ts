/**
 * app/api/admin/usage/route.ts
 *
 * GET /api/admin/usage?range=today|7d|30d|90d|all|custom&from=&to=
 *                     &userId=&tzOffset=
 *
 * Deployment-wide usage report. Totals for `range=all` come from each key's
 * running counter (`UsageTotals` hash). Range and breakdown figures come from
 * `usage_buckets`, whose older hours are merged into day rows rather than
 * deleted — so every range is complete at whatever resolution it has aged into.
 */
import { defineRoute, ok } from "@/lib/http/api";
import { listAllApiKeyIdsForUsage } from "@/lib/db/keys";
import { loadUsageReportCached } from "@/lib/usage/load";
import { parseTzOffset, rangeToJson, resolveRange } from "@/lib/usage/report";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const url = new URL(req.url);
    const tzOffsetMinutes = parseTzOffset(url.searchParams.get("tzOffset"));
    const userId = url.searchParams.get("userId") ?? undefined;
    const range = resolveRange({
      key: url.searchParams.get("range") ?? "all",
      from: url.searchParams.get("from"),
      to: url.searchParams.get("to"),
      tzOffsetMinutes,
    });

    // Every id the money can be traced through, deleted keys included — their
    // ledger rows outlive the `api_keys` row, so a set built from the key list
    // alone under-reported the very spending this endpoint exists to report.
    const keyIds = await listAllApiKeyIdsForUsage({ userId });
    const report = await loadUsageReportCached({
      keyIds,
      tzOffsetMinutes,
      range,
      includeUsers: true,
    });

    return ok({
      range: rangeToJson(report.range),
      summary: report.summary,
      series: report.series,
      byKey: report.byKey,
      byModel: report.byModel,
      byUser: report.byUser,
      byProvider: report.byProvider,
      // A subset of the figures above, for the web-search card. Not additive.
      webSearch: report.webSearch,
    });
  },
});
