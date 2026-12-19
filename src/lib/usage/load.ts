/**
 * src/lib/usage/load.ts
 *
 * Server-side orchestration for the usage screens/APIs: read the pre-aggregated
 * `usage_buckets` table and hand it to the pure aggregators in ./report and
 * ./buckets.
 *
 * Range figures are summed from `usage_buckets`, which is written as traffic
 * happens and is never thrown away by age — old hourly rows are merged into day
 * rows (`rollupUsageBuckets`) rather than deleted, so the table keeps every
 * figure at whatever resolution it has aged into. A window therefore costs the
 * same whether the key made ten requests in it or ten million, and the answer is
 * complete whether the range is today or two years back.
 *
 * "All time" totals come from the running per-key counters (accurate even when a
 * key has more than `MAX_LOGS_PER_KEY` retained rows). Range and breakdown
 * figures come from the buckets.
 *
 * A short data cache memoises the report for `REPORT_REVALIDATE_SECONDS`, which
 * makes switching back and forth between ranges (and refresh) cheap. Usage is
 * append-only and the UI already warns that figures can lag, so a 30s cache
 * changes no user-visible semantics except freshness.
 */
import { unstable_cache } from "next/cache";
import { aggregateByKeyMany, listUsageBuckets } from "@/lib/db/usage";
import {
  EMPTY_USAGE_SUMMARY,
  fillSeries,
  trailingWeeksRange,
  type UsageGrain,
  type UsageGroupRow,
  type UsageRange,
  type UsageSeriesPoint,
  type UsageSummary,
} from "./report";
import {
  groupBuckets,
  seriesFromBuckets,
  summarizeBuckets,
} from "./buckets";
import { isWebSearchUsage } from "../search/usage";

/**
 * Web search, as a **subset** of the report above.
 *
 * Search rows are already inside `summary`, `series` and every breakdown —
 * `recordUsage` writes them like any other request. This view exists so an
 * operator can see how much of the total is search; it must never be added to
 * the totals, and no page renders it as an extra breakdown row.
 */
export interface UsageWebSearchReport {
  summary: UsageSummary;
  series: UsageSeriesPoint[];
  byProvider: UsageGroupRow[];
}

export interface UsageReport {
  /**
   * The window that was actually reported. Usually the requested range, but a
   * range old enough to have been merged to day buckets is reported at day
   * grain even if it asked for hours — see the coarsening note in
   * `loadUsageReport`.
   */
  range: UsageRange;
  summary: UsageSummary;
  series: UsageSeriesPoint[];
  byKey: UsageGroupRow[];
  byModel: UsageGroupRow[];
  byProvider: UsageGroupRow[];
  byUser: UsageGroupRow[];
  /** A filtered view of the figures above, never an addition to them. */
  webSearch: UsageWebSearchReport;
}

export interface LoadUsageReportInput {
  keyIds: readonly string[];
  tzOffsetMinutes: number;
  range: UsageRange;
  /** Restrict to a single client model (the "指定模型" scope). */
  model?: string;
  /** Include the per-user breakdown (admin only). */
  includeUsers?: boolean;
}

/** How long a computed report stays warm in the Next data cache. */
const REPORT_REVALIDATE_SECONDS = 30;

export async function loadUsageReport(
  input: LoadUsageReportInput,
): Promise<UsageReport> {
  const { keyIds, tzOffsetMinutes, range } = input;

  const bucketRows = (
    await listUsageBuckets(keyIds, {
      ...(range.fromIso ? { fromIso: range.fromIso } : {}),
      ...(range.toIso ? { toIso: range.toIso } : {}),
    })
  ).filter((row) => (input.model ? row.model === input.model : true));

  /**
   * A day bucket only exists once its hours have aged past the rollup horizon
   * and been merged into it. If this window contains one while the range asked
   * for hours, report the day instead of the hour: the day row no longer knows
   * where inside the day the traffic happened, and `fillSeries` drops any point
   * the enumerated hour axis cannot name. Naming the day bucket honestly is a
   * coarser answer, not a wrong one; a single phantom spike at midnight would be
   * the wrong one.
   */
  const grain: UsageGrain =
    range.grain === "hour" && bucketRows.some((row) => row.bucket.length === 10)
      ? "day"
      : range.grain;
  const window: UsageRange = grain === range.grain ? range : { ...range, grain };

  // "All time" totals are lifetime, from the running counters; the series and
  // the breakdowns below come from the buckets, which are never pruned.
  const summary =
    range.key === "all" && !input.model
      ? await sumAllTime(keyIds)
      : summarizeBuckets(bucketRows);
  const searchRows = bucketRows.filter(isWebSearchUsage);
  return {
    range: window,
    summary,
    series: fillSeries(
      seriesFromBuckets(bucketRows, grain, tzOffsetMinutes),
      window,
      tzOffsetMinutes,
    ),
    byKey: groupBuckets(bucketRows, "apiKeyId"),
    byModel: groupBuckets(bucketRows, "model"),
    byProvider: groupBuckets(bucketRows, "providerId"),
    byUser: input.includeUsers ? groupBuckets(bucketRows, "userId") : [],
    webSearch: {
      summary: summarizeBuckets(searchRows),
      series: fillSeries(
        seriesFromBuckets(searchRows, grain, tzOffsetMinutes),
        window,
        tzOffsetMinutes,
      ),
      byProvider: groupBuckets(searchRows, "providerId"),
    },
  };
}

/**
 * Cached wrapper used by the pages and routes. Ids are sorted so the cache key
 * is stable regardless of how the caller enumerated the keys.
 */
export async function loadUsageReportCached(
  input: LoadUsageReportInput,
): Promise<UsageReport> {
  const ids = [...input.keyIds].sort();
  return cachedReport(
    ids.join(","),
    input.tzOffsetMinutes,
    input.range,
    input.model ?? "",
    input.includeUsers ?? false,
  );
}

const cachedReport = unstable_cache(
  async (
    keyIdsCsv: string,
    tzOffsetMinutes: number,
    range: UsageRange,
    model: string,
    includeUsers: boolean,
  ): Promise<UsageReport> =>
    loadUsageReport({
      keyIds: keyIdsCsv ? keyIdsCsv.split(",") : [],
      tzOffsetMinutes,
      range,
      model: model || undefined,
      includeUsers,
    }),
  ["usage-report"],
  { revalidate: REPORT_REVALIDATE_SECONDS },
);

/** Weeks of daily buckets the activity heatmap draws. */
export const HEATMAP_WEEKS = 26;

/**
 * The daily usage series for the heatmap, independent of the selected range.
 *
 * Loaded through the same cached report path so switching ranges does not
 * re-scan the bucket table for the heatmap; the cache key includes the window.
 */
export async function loadHeatmapSeriesCached(input: {
  keyIds: readonly string[];
  tzOffsetMinutes: number;
  model?: string;
}): Promise<UsageSeriesPoint[]> {
  if (input.keyIds.length === 0) return [];
  const report = await loadUsageReportCached({
    keyIds: input.keyIds,
    tzOffsetMinutes: input.tzOffsetMinutes,
    model: input.model,
    range: trailingWeeksRange(HEATMAP_WEEKS, input.tzOffsetMinutes),
  });
  return report.series;
}

/** Lifetime totals from the running per-key counters. */
export async function sumAllTime(keyIds: readonly string[]): Promise<UsageSummary> {
  if (keyIds.length === 0) return { ...EMPTY_USAGE_SUMMARY };
  const perKey = await aggregateByKeyMany(keyIds);
  return perKey.reduce<UsageSummary>(
    (acc, totals) => ({
      requests: acc.requests + totals.requestCount,
      promptTokens: acc.promptTokens + totals.promptTokens,
      completionTokens: acc.completionTokens + totals.completionTokens,
      totalTokens: acc.totalTokens + totals.totalTokens,
      creditsUsed: acc.creditsUsed + totals.creditsUsed,
      images: acc.images + totals.images,
      cachedPromptTokens: acc.cachedPromptTokens + totals.cachedPromptTokens,
      cacheReportedPromptTokens: acc.cacheReportedPromptTokens + totals.cacheReportedPromptTokens,
      cacheReportedRequests: acc.cacheReportedRequests + totals.cacheReportedRequests,
    }),
    { ...EMPTY_USAGE_SUMMARY },
  );
}

/** Cached lifetime totals (same 30s window as the report cache). */
export async function sumAllTimeCached(
  keyIds: readonly string[],
): Promise<UsageSummary> {
  return cachedSumAllTime([...keyIds].sort().join(","));
}

const cachedSumAllTime = unstable_cache(
  async (keyIdsCsv: string): Promise<UsageSummary> =>
    sumAllTime(keyIdsCsv ? keyIdsCsv.split(",") : []),
  ["usage-lifetime"],
  { revalidate: REPORT_REVALIDATE_SECONDS },
);
