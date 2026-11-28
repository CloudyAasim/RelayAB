/**
 * tests/unit/usage-rollup.test.ts
 *
 * Old traffic is merged, never deleted. `rollupUsageBuckets` sums hourly buckets
 * older than `ROLLUP_HORIZON_DAYS` into their UTC day and removes only the hours
 * it just summed, so the table keeps every figure for ever at a coarser
 * resolution instead of dropping it to save space.
 *
 * That is only acceptable if nothing moves: the tests below assert the totals
 * are identical before and after a rollup, that recent hours are left alone,
 * that an existing day row is incremented rather than overwritten, and that the
 * merge neither doubles on a second run nor reappears when a rebuild re-derives
 * buckets from the surviving log rows.
 */
import { describe, it, expect, beforeEach } from "vitest";

import { __resetDbForTest, getAll, getOne, run } from "@/lib/db/sqlite";
import {
  ROLLUP_HORIZON_DAYS,
  __resetBucketPreparationForTest,
  rebuildUsageBuckets,
  rollupUsageBuckets,
  utcDayOf,
} from "@/lib/db/usage";
import { loadUsageReport } from "@/lib/usage/load";
import { resolveRange } from "@/lib/usage/report";

/** A fixed "now" so the 100-day cutoff is a known day, not today's date. */
const NOW = new Date("2026-11-28T12:00:00.000Z");
const NOW_MS = NOW.getTime();
const CUTOFF_DAY = utcDayOf(
  new Date(NOW_MS - ROLLUP_HORIZON_DAYS * 86_400_000).toISOString(),
);

interface StoredBucket {
  api_key_id: string;
  provider_id: string;
  model: string;
  bucket: string;
  requests: number;
  credits_used: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  images: number;
  cached_prompt_tokens: number;
  cache_reported_prompt_tokens: number;
  cache_reported_requests: number;
}

function seedBucket(over: Partial<StoredBucket> & { bucket: string }): void {
  run(
    `INSERT OR REPLACE INTO usage_buckets
       (api_key_id, provider_id, model, bucket, user_id,
        prompt_tokens, completion_tokens, total_tokens, credits_used, images, requests,
        cached_prompt_tokens, cache_reported_prompt_tokens, cache_reported_requests)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      over.api_key_id ?? "k1",
      over.provider_id ?? "prov",
      over.model ?? "m-a",
      over.bucket,
      "u1",
      over.prompt_tokens ?? 0,
      over.completion_tokens ?? 0,
      over.total_tokens ?? 0,
      over.credits_used ?? 0,
      over.images ?? 0,
      over.requests ?? 1,
      over.cached_prompt_tokens ?? 0,
      over.cache_reported_prompt_tokens ?? 0,
      over.cache_reported_requests ?? 0,
    ],
  );
}

/** Every counter summed across the whole table — the figure that must not move. */
function tableTotals() {
  return getOne<{
    requests: number;
    credits: number;
    prompt: number;
    completion: number;
    total: number;
    images: number;
    cached: number;
    cacheReportedPrompt: number;
    cacheReportedRequests: number;
  }>(
    `SELECT SUM(requests) AS requests, SUM(credits_used) AS credits,
            SUM(prompt_tokens) AS prompt, SUM(completion_tokens) AS completion,
            SUM(total_tokens) AS total, SUM(images) AS images,
            SUM(cached_prompt_tokens) AS cached,
            SUM(cache_reported_prompt_tokens) AS cacheReportedPrompt,
            SUM(cache_reported_requests) AS cacheReportedRequests
       FROM usage_buckets`,
  );
}

const allBuckets = (): StoredBucket[] =>
  getAll<StoredBucket>("SELECT * FROM usage_buckets ORDER BY bucket, model");

/** Two hours of one day, a third model on the same day, and an older day with a
 *  pre-existing day row that the merge has to add to rather than replace. */
function seedOldAndRecent(): void {
  // Day 2026-08-19: two hours of m-a …
  seedBucket({ bucket: "2026-08-19T03", credits_used: 5, requests: 1, prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 });
  seedBucket({ bucket: "2026-08-19T04", credits_used: 7, requests: 2, prompt_tokens: 20, completion_tokens: 4, total_tokens: 24 });
  // … a second model in the same day …
  seedBucket({ bucket: "2026-08-19T05", model: "m-b", credits_used: 3, requests: 1 });
  // … and an older day that already has a day row (the upsert path).
  seedBucket({ bucket: "2026-08-01T10", credits_used: 100, requests: 4 });
  seedBucket({ bucket: "2026-08-01", credits_used: 1000, requests: 10 });
  // Recent hours, inside the horizon: these must stay hourly.
  seedBucket({ bucket: "2026-11-28T10", credits_used: 1, requests: 1 });
  seedBucket({ bucket: "2026-11-27T22", credits_used: 2, requests: 3 });
}

describe("rollupUsageBuckets conserves every counter", () => {
  beforeEach(() => {
    __resetDbForTest();
    __resetBucketPreparationForTest();
  });

  it("merges old hours into UTC days and leaves the totals untouched", () => {
    seedOldAndRecent();
    const before = tableTotals();

    rollupUsageBuckets(NOW_MS);

    expect(tableTotals()).toEqual(before);

    // The hour rows older than the horizon are gone …
    const hours = allBuckets().filter((b) => b.bucket.length === 13);
    expect(hours.every((b) => utcDayOf(`${b.bucket}:00:00.000Z`) >= CUTOFF_DAY)).toBe(true);
    // … and their traffic is in the day rows.
    const aug19 = allBuckets().filter((b) => b.bucket === "2026-08-19");
    expect(aug19).toHaveLength(2);
    expect(aug19.find((b) => b.model === "m-a")).toMatchObject({
      requests: 3,
      credits_used: 12,
      prompt_tokens: 30,
      completion_tokens: 6,
      total_tokens: 36,
    });
    expect(aug19.find((b) => b.model === "m-b")).toMatchObject({
      requests: 1,
      credits_used: 3,
    });
  });

  it("increments an existing day row instead of overwriting it", () => {
    seedOldAndRecent();
    rollupUsageBuckets(NOW_MS);

    expect(allBuckets().find((b) => b.bucket === "2026-08-01")).toMatchObject({
      requests: 14, // 10 already there + 4 merged
      credits_used: 1100, // 1000 + 100
    });
  });

  it("leaves hours inside the horizon at hour resolution", () => {
    seedOldAndRecent();
    rollupUsageBuckets(NOW_MS);

    const kept = allBuckets()
      .filter((b) => b.bucket.length === 13)
      .map((b) => b.bucket)
      .sort();
    expect(kept).toEqual(["2026-11-27T22", "2026-11-28T10"]);
    // No day row was minted for a recent day.
    expect(allBuckets().some((b) => b.bucket === "2026-11-28")).toBe(false);
  });

  it("is idempotent — a second run changes nothing", () => {
    seedOldAndRecent();
    rollupUsageBuckets(NOW_MS);
    const once = allBuckets();
    rollupUsageBuckets(NOW_MS);
    expect(allBuckets()).toEqual(once);
  });

  it("a rebuild does not resurrect the merged hours", () => {
    // Logs still describe the old hours — the same traffic the rollup folded
    // into the day row. A rebuild that re-derived hours blindly would count it
    // twice; the day row must keep it out.
    seedOldAndRecent();
    const before = tableTotals();
    for (const at of ["2026-08-19T03:00:00.000Z", "2026-08-19T04:00:00.000Z"]) {
      run(
        `INSERT INTO usage_logs
           (id, api_key_id, user_id, provider_id, model, upstream_model,
            prompt_tokens, completion_tokens, total_tokens, credits_used,
            images, capability, status, error_message, billing_mode, created_at,
            cached_prompt_tokens, cache_write_tokens)
         VALUES (?,?,?,?,?,?,?,?,?,?,NULL,NULL,?,NULL,'usage',?,NULL,NULL)`,
        [`log-${at}`, "k1", "u1", "prov", "m-a", "m-a", 1, 1, 2, 1, "success", at],
      );
    }

    rollupUsageBuckets(NOW_MS);
    const afterRollup = tableTotals();

    rebuildUsageBuckets();

    // No hour row reappears under the merged day, and the totals are still the
    // same ones the rollup preserved.
    expect(allBuckets().filter((b) => b.bucket === "2026-08-19T03")).toHaveLength(0);
    expect(allBuckets().filter((b) => b.bucket === "2026-08-19T04")).toHaveLength(0);
    expect(tableTotals()).toEqual(afterRollup);
    expect(afterRollup).toEqual(before);
  });
});

describe("a range that touches a merged day reports at day grain", () => {
  beforeEach(() => {
    __resetDbForTest();
    __resetBucketPreparationForTest();
  });

  it("coarsens hour→day and still contains the day's traffic", async () => {
    // One whole UTC day's traffic, then merged: only the day row remains.
    seedBucket({ bucket: "2026-08-19T03", credits_used: 5, requests: 1 });
    seedBucket({ bucket: "2026-08-19T09", credits_used: 7, requests: 2 });
    rollupUsageBuckets(NOW_MS);
    expect(allBuckets().map((b) => b.bucket)).toEqual(["2026-08-19"]);

    // A single-day custom range asks for hours …
    const range = resolveRange({
      key: "custom",
      from: "2026-08-19",
      to: "2026-08-19",
      tzOffsetMinutes: 0,
    });
    expect(range.grain).toBe("hour");

    const report = await loadUsageReport({ keyIds: ["k1"], tzOffsetMinutes: 0, range });

    // … but the only record is a day, so the report answers at day grain and the
    // series keeps the point rather than dropping a bucket the hour axis can't name.
    expect(report.range.grain).toBe("day");
    expect(report.summary.requests).toBe(3);
    expect(report.summary.creditsUsed).toBe(12);
    expect(report.series.some((p) => p.bucket === "2026-08-19" && p.requests === 3)).toBe(true);
  });
});
