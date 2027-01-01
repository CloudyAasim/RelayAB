/**
 * tests/unit/usage-cache-hit-rate.test.ts
 *
 * A cache hit rate that reads 0% when the truth is "nobody has looked" is a
 * claim about a vendor's behaviour, made out of an empty column.
 *
 * Cache tokens are optional on a usage row on purpose. A vendor that does not
 * report a cache writes no figure, and "no prompt was ever served from cache"
 * and "this vendor does not report a cache" are different facts — the first is a
 * measurement, the second is an absence of one. This file keeps them apart.
 *
 * The reporting count is what separates them, so the aggregation has to carry it
 * and the render has to branch on it. Neither is optional: a rate computed over
 * all requests, or a zero painted where nothing was reported, both look right
 * on the page and are both wrong.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

import {
  EMPTY_USAGE_SUMMARY,
  addSummary,
  cacheHitRate,
  sumSummaries,
  type UsageSummary,
} from "@/lib/usage/report";
import type { UsageLog } from "@/lib/db/types";

function log(over: Partial<UsageLog>): UsageLog {
  return {
    id: "l",
    userId: "u",
    apiKeyId: "k",
    providerId: "p",
    model: "m",
    // Required by `UsageLogSchema` on the path that actually writes. The tests
    // above never touch it because they go through `addSummary` directly, which
    // is exactly the kind of gap that only shows up once a test stops stubbing.
    upstreamModel: "m",
    status: "success",
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    creditsUsed: 0,
    createdAt: "2026-10-01T00:00:00.000Z",
    ...over,
  } as UsageLog;
}

const collect = (logs: UsageLog[]): UsageSummary => {
  const acc = { ...EMPTY_USAGE_SUMMARY };
  for (const l of logs) addSummary(acc, l);
  return acc;
};

describe("the aggregation knows who reported a cache", () => {
  it("counts a row only when it carried a figure", () => {
    const s = collect([
      log({ promptTokens: 100, cachedPromptTokens: 40 }),
      log({ promptTokens: 100, cachedPromptTokens: 0 }),
      log({ promptTokens: 100 }), // vendor reported nothing
    ]);
    expect(s.cachedPromptTokens).toBe(40);
    expect(s.cacheReportedRequests).toBe(2);
    expect(s.requests).toBe(3);
  });

  it("a row reporting zero is not the same as a row reporting nothing", () => {
    // Both produce the same cached total. Only the count separates them.
    const zero = collect([log({ promptTokens: 100, cachedPromptTokens: 0 })]);
    const silent = collect([log({ promptTokens: 100 })]);
    expect(zero.cachedPromptTokens).toBe(silent.cachedPromptTokens);
    expect(zero.cacheReportedRequests).toBe(1);
    expect(silent.cacheReportedRequests).toBe(0);
  });

  it("and failed requests do not vote either way", () => {
    const s = collect([
      log({ status: "error", promptTokens: 10, cachedPromptTokens: 5 }),
      log({ promptTokens: 100, cachedPromptTokens: 25 }),
    ]);
    expect(s.requests).toBe(1);
    expect(s.cacheReportedRequests).toBe(1);
  });

  it("summing summaries keeps both halves", () => {
    const total = sumSummaries([
      { ...EMPTY_USAGE_SUMMARY, cachedPromptTokens: 10, cacheReportedRequests: 1 },
      { ...EMPTY_USAGE_SUMMARY, cachedPromptTokens: 5, cacheReportedRequests: 2 },
    ]);
    expect(total.cachedPromptTokens).toBe(15);
    expect(total.cacheReportedRequests).toBe(3);
  });
});

describe("the rate", () => {
  it("is cached over prompt, which is the set the cache is served from", () => {
    // The same subset billing charges the remainder of, so the fraction means
    // the same thing here as it does on an invoice.
    expect(cacheHitRate(collect([log({ promptTokens: 1000, cachedPromptTokens: 250 })]))?.rate).toBe(
      0.25,
    );
  });

  it("denominator covers only the rows that reported", () => {
    // One row says 100 of 100 was cached; the next says nothing. Counting the
    // silent row's prompt tokens in the denominator while leaving it out of the
    // numerator reports 50% for a vendor that served 100% of what it reported —
    // and both numbers are individually right, which is what makes it plausible.
    const s = collect([
      log({ promptTokens: 100, cachedPromptTokens: 100 }),
      log({ promptTokens: 100 }),
    ]);
    expect(cacheHitRate(s)?.rate).toBe(1);
    expect(s.promptTokens).toBe(200);
    expect(s.cacheReportedPromptTokens).toBe(100);
  });

  it("hands back the two figures it was computed from, so a caller cannot print others", () => {
    // The page once showed `100.0%` directly above `20,675 / 2,836,513` — the
    // rate over the reporting rows, the hint over the whole period. It read as
    // 0.7%. The two numbers are returned together precisely so that a caller
    // formatting its own denominator cannot drift from the one above it.
    const s = collect([
      log({ promptTokens: 100, cachedPromptTokens: 100 }),
      log({ promptTokens: 900_000 }),
    ]);
    const hit = cacheHitRate(s)!;
    expect(hit.rate).toBe(1);
    expect(hit.cachedTokens).toBe(100);
    expect(hit.reportedPromptTokens).toBe(100);
    expect(hit.reportedRequests).toBe(1);
    // The rate is reproducible from exactly what is printed, to the digit.
    expect(hit.cachedTokens / hit.reportedPromptTokens).toBe(hit.rate);
  });

  it("is unknown, not zero, when nothing reported a cache", () => {
    // The whole point. A 0% here says the vendor never caches.
    expect(cacheHitRate(collect([log({ promptTokens: 100 })]))).toBeNull();
    expect(cacheHitRate(EMPTY_USAGE_SUMMARY)).toBeNull();
  });

  it("is zero when reporting said so", () => {
    expect(cacheHitRate(collect([log({ promptTokens: 100, cachedPromptTokens: 0 })]))?.rate).toBe(0);
  });

  it("ignores silence in a period where somebody else spoke", () => {
    // Mixed period: the rate describes the requests that reported, and the count
    // says how many that was. Averaging the silent ones in as zero would
    // understate every vendor that reports intermittently.
    const s = collect([
      log({ promptTokens: 100, cachedPromptTokens: 100 }),
      log({ promptTokens: 100 }),
    ]);
    expect(cacheHitRate(s)?.rate).toBe(1);
    expect(s.cacheReportedRequests).toBe(1);
  });

  it("is unknown rather than infinite when there were no prompt tokens", () => {
    expect(cacheHitRate(collect([log({ promptTokens: 0, cachedPromptTokens: 0 })]))).toBeNull();
  });

  it("never exceeds one, even if a vendor reports more than it sent", () => {
    // Defensive: a bad figure should not produce a 140% bar.
    expect(cacheHitRate(collect([log({ promptTokens: 100, cachedPromptTokens: 140 })]))?.rate).toBe(1);
  });
});

describe("the two views of the same deployment agree", () => {
  it("because the running counters carry the cache figures too", async () => {
    // The all-time totals come from `usage_totals`, not from the request rows.
    // With no cache column there, that view could only ever say 「未上报」 — and
    // 「未上报」 claims the vendor never reported a cache, which the same
    // deployment contradicts in every range view. Two views of one deployment
    // disagreeing about a vendor is worse than either number being wrong.
    const { aggregateByKey } = await import("@/lib/db/usage");
    const { recordUsage } = await import("@/lib/db/usage");
    const { __resetDbForTest } = await import("@/lib/db/sqlite");

    __resetDbForTest();
    await recordUsage(log({ apiKeyId: "k1", promptTokens: 100, cachedPromptTokens: 100 }));
    await recordUsage(log({ apiKeyId: "k1", promptTokens: 900 }));

    const totals = await aggregateByKey("k1");
    // The denominator is the reporting request's whole prompt, not the period's.
    expect(totals.cachedPromptTokens).toBe(100);
    expect(totals.cacheReportedPromptTokens).toBe(100);
    expect(totals.cacheReportedRequests).toBe(1);
    expect(totals.promptTokens).toBe(1000);

    // And the all-time view reaches the same answer the range view does.
    const hit = cacheHitRate(totals);
    expect(hit?.rate).toBe(1);
  });

  it("and the table the counters live in has those columns", async () => {
    const { __resetDbForTest, getAll } = await import("@/lib/db/sqlite");
    __resetDbForTest();
    const cols = getAll<{ name: string }>("PRAGMA table_info(usage_totals)", []).map((c) => c.name);
    // `CREATE TABLE IF NOT EXISTS` cannot widen a deployed table, so the columns
    // exist in two places on purpose: the schema, and the ADD COLUMN list.
    for (const c of ["cached_prompt_tokens", "cache_reported_prompt_tokens", "cache_reported_requests"]) {
      expect(cols, `usage_totals is missing ${c}`).toContain(c);
    }
  });
});

describe("the page", () => {
  const page = () =>
    readFileSync(`${process.cwd()}/src/app/(user)/dashboard/usage/page.tsx`, "utf-8");
  const hero = () =>
    readFileSync(`${process.cwd()}/src/components/usage/UsageHeroPanel.tsx`, "utf-8");
  const reportView = () =>
    readFileSync(`${process.cwd()}/src/components/usage/UsageReportView.tsx`, "utf-8");

  it("shows the rate in the usage hero above the trend", () => {
    expect(page()).toContain("<UsageReportView");
    expect(page()).toContain("summary={report.summary}");
    expect(reportView()).toContain("<UsageHeroPanel");
    expect(hero()).toContain("cacheHitRate(summary)");
  });

  it("and has a word for unknown, so it never renders a bare 0%", () => {
    const src = hero();
    expect(src).toContain("usage.stat.cacheUnreported");
    expect(src).toMatch(/hit === null\s*\n?\s*\?\s*translate\(locale, "usage\.stat\.cacheUnreported"\)/);
  });

  it("and prints the figures the rate was computed from, never the period totals", () => {
    // The bug this pins: the percentage above and the numbers below were two
    // different denominators, and both were individually correct.
    const src = hero();
    expect(src).toContain("cached: formatNumber(hit.cachedTokens, locale)");
    expect(src).toContain("prompt: formatNumber(hit.reportedPromptTokens, locale)");
    expect(src).toContain("reported: formatNumber(hit.reportedRequests, locale)");
    // The one that made it look like 0.7% under a 100% heading.
    expect(src).not.toContain("prompt: formatNumber(report.summary.promptTokens)");
    expect(src).not.toContain("cached: formatNumber(report.summary.cachedPromptTokens)");
  });
});