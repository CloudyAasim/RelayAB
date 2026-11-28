/**
 * src/lib/usage/buckets.ts
 *
 * The same four figures, read from pre-aggregated buckets instead of from rows.
 *
 * `usage_logs` is capped per key, so a report that scans it undercounts a busy
 * key in exactly the window where the numbers matter. Every figure below is
 * therefore summed from `usage_buckets`, which is written as traffic happens and
 * is not bounded.
 *
 * A bucket is an hour (`YYYY-MM-DDTHH`) until it ages past the rollup horizon,
 * when its counters are merged into the day row (`YYYY-MM-DD`) and the hour row
 * is removed. The length of the string is the resolution, and every function
 * here only adds rows up, so a mixed table sums to exactly what the hourly table
 * did. `usage-bucket-equivalence.test.ts` checks that equivalence against the
 * row path.
 */
import type { UsageSummary, UsageSeriesPoint, UsageGroupRow, UsageGrain } from "./report";
import { EMPTY_USAGE_SUMMARY } from "./report";

/** What the db layer hands over. Declared here so this file needs no db import. */
export interface BucketRow {
  apiKeyId: string;
  userId: string;
  providerId: string;
  model: string;
  /**
   * UTC hour (`YYYY-MM-DDTHH`, 13 chars), or UTC day (`YYYY-MM-DD`, 10 chars)
   * once that hour has been rolled up.
   */
  bucket: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  creditsUsed: number;
  images: number;
  requests: number;
  cachedPromptTokens: number;
  cacheReportedPromptTokens: number;
  cacheReportedRequests: number;
}

/** Add a bucket's ten counters into a summary-shaped accumulator. */
export function addBucket(acc: UsageSummary, row: BucketRow): void {
  acc.requests += row.requests;
  acc.promptTokens += row.promptTokens;
  acc.completionTokens += row.completionTokens;
  acc.totalTokens += row.totalTokens;
  acc.creditsUsed += row.creditsUsed;
  acc.images += row.images;
  acc.cachedPromptTokens += row.cachedPromptTokens;
  acc.cacheReportedPromptTokens += row.cacheReportedPromptTokens;
  acc.cacheReportedRequests += row.cacheReportedRequests;
}

/**
 * The instant a bucket starts at, whether it names an hour or a day.
 *
 * The stored form is a label, not an instant, so it has to be completed back
 * into one. Note the seconds: `…T04:00.000Z` is not a valid ISO instant and
 * parses as NaN, which is a silent way to lose every date on a chart.
 */
function bucketStartMs(bucket: string): number {
  const ms = Date.parse(bucket.length === 10 ? `${bucket}T00:00:00.000Z` : `${bucket}:00:00.000Z`);
  if (!Number.isFinite(ms)) {
    throw new Error(`not a usable UTC bucket: ${JSON.stringify(bucket)}`);
  }
  return ms;
}

/**
 * The reader's own bucket for a stored one.
 *
 * Both display zones are whole hours (UTC+0 and UTC+8), so a reader's hour is
 * exactly one stored bucket shifted by a whole number of hours — and a day is
 * exactly 24 of them. Both facts are load-bearing: a half-hour zone would make
 * this a split rather than a rename, which is why `utcHourOf` is where that
 * change would have to start.
 *
 * A day bucket asked for an hourly series lands in the reader's hour its UTC day
 * begins in, because the stored row no longer knows where inside the day the
 * traffic happened. The report coarsens such a window to day grain, so this is a
 * last resort rather than the normal path.
 */
function localBucketOf(row: BucketRow, grain: UsageGrain, tzOffsetMinutes: number): string {
  const d = new Date(bucketStartMs(row.bucket) + tzOffsetMinutes * 60_000);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  if (grain === "day") return `${y}-${mo}-${da}`;
  return `${y}-${mo}-${da}T${String(d.getUTCHours()).padStart(2, "0")}`;
}

/** Total across every bucket. */
export function summarizeBuckets(rows: readonly BucketRow[]): UsageSummary {
  const acc = { ...EMPTY_USAGE_SUMMARY };
  for (const row of rows) addBucket(acc, row);
  return acc;
}

/** One point per reader-facing bucket, hour rows summed into day buckets. */
export function seriesFromBuckets(
  rows: readonly BucketRow[],
  grain: UsageGrain,
  tzOffsetMinutes: number,
): UsageSeriesPoint[] {
  const buckets = new Map<string, UsageSeriesPoint>();
  for (const row of rows) {
    const bucket = localBucketOf(row, grain, tzOffsetMinutes);
    const cur =
      buckets.get(bucket) ?? {
        bucket,
        requests: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        creditsUsed: 0,
        images: 0,
        cachedPromptTokens: 0,
        cacheReportedPromptTokens: 0,
        cacheReportedRequests: 0,
      };
    cur.requests += row.requests;
    cur.promptTokens += row.promptTokens;
    cur.completionTokens += row.completionTokens;
    cur.totalTokens += row.totalTokens;
    cur.creditsUsed += row.creditsUsed;
    cur.images += row.images;
    cur.cachedPromptTokens += row.cachedPromptTokens;
    cur.cacheReportedPromptTokens += row.cacheReportedPromptTokens;
    cur.cacheReportedRequests += row.cacheReportedRequests;
    buckets.set(bucket, cur);
  }
  return [...buckets.values()].sort((a, b) => a.bucket.localeCompare(b.bucket));
}

/** Which grouping each breakdown column reads off a bucket row. */
const GROUP_FIELD = {
  apiKeyId: "apiKeyId",
  userId: "userId",
  model: "model",
  providerId: "providerId",
} as const;

export type BucketGroupField = keyof typeof GROUP_FIELD;

/** Rows grouped the way `report.group` groups logs, biggest spenders first. */
export function groupBuckets(
  rows: readonly BucketRow[],
  field: BucketGroupField,
): UsageGroupRow[] {
  const groups = new Map<string, UsageGroupRow>();
  for (const row of rows) {
    const id = row[GROUP_FIELD[field]];
    const cur = groups.get(id) ?? { id, ...EMPTY_USAGE_SUMMARY };
    addBucket(cur, row);
    groups.set(id, cur);
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.creditsUsed - a.creditsUsed ||
      b.totalTokens - a.totalTokens ||
      a.id.localeCompare(b.id),
  );
}
