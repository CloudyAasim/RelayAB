/**
 * The admin overview is the only surface where the billing mode is visible.
 * These are markup invariants (same style as the other `*-invariants` tests):
 * they pin the wiring so a later refactor cannot quietly drop the column and
 * leave estimated rows indistinguishable from measured ones.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const ROOT = join(__dirname, "..", "..");
const PAGE = readFileSync(join(ROOT, "src/app/(admin)/admin/page.tsx"), "utf-8");
const USAGE = readFileSync(join(ROOT, "src/lib/db/usage.ts"), "utf-8");
const DICT = readFileSync(join(ROOT, "src/lib/i18n/dict.ts"), "utf-8");

describe("admin overview: recent usage table", () => {
  it("reads recent usage across keys", () => {
    expect(PAGE).toContain("listRecentUsage");
    expect(USAGE).toContain("export async function listRecentUsage");
  });

  it("renders a billing-mode column", () => {
    expect(PAGE).toContain('t("admin.overview.billingMode")');
    expect(PAGE).toContain('t("admin.overview.recentUsage")');
  });

  it("distinguishes estimated from measured rows", () => {
    expect(PAGE).toMatch(/billingMode === "estimated"/);
    expect(PAGE).toContain('t("admin.overview.billingEstimated")');
    expect(PAGE).toContain('t("admin.overview.billingMeasured")');
  });

  it("localizes every new key in both dictionaries", () => {
    for (const key of [
      "admin.overview.recentUsage",
      "admin.overview.recentUsageDesc",
      "admin.overview.recentUsageEmpty",
      "admin.overview.billingMode",
      "admin.overview.billingMeasured",
      "admin.overview.billingEstimated",
      "admin.overview.billingFailed",
    ]) {
      const occurrences = DICT.split(`"${key}":`).length - 1;
      expect(occurrences, `${key} should exist in zh-CN and en`).toBe(2);
    }
  });
});

describe("admin overview: dense layout", () => {
  it("charts the last seven days from the cached report", () => {
    expect(PAGE).toContain("loadUsageReportCached");
    expect(PAGE).toContain("sumAllTimeCached");
    expect(PAGE).toMatch(/key: "7d"/);
    expect(PAGE).toContain("<UsageBarChart");
  });

  it("draws the cache hit rate only when the vendor reported one", () => {
    // A rendered `0%` for a vendor that never reported would be a claim, not a
    // reading — the null branch has to stay reachable.
    expect(PAGE).toContain("cacheHitRate(week.summary)");
    expect(PAGE).toMatch(/weekCacheHit \?/);
  });

  it("drops zero-credit rows before ranking spenders", () => {
    expect(PAGE).toMatch(/rows\.filter\(\(row\) => row\.creditsUsed > 0\)/);
  });

  it("localizes every key the layout added", () => {
    for (const key of [
      "admin.stat.credits",
      "admin.overview.trend",
      "admin.overview.trendLink",
      "admin.overview.trendCredits",
      "admin.overview.trendTokens",
      "admin.overview.trendRequests",
      "admin.overview.topModels",
      "admin.overview.topProviders",
      "admin.overview.removedProvider",
    ]) {
      const occurrences = DICT.split(`"${key}":`).length - 1;
      expect(occurrences, `${key} should exist in zh-CN and en`).toBe(2);
      expect(PAGE).toContain(`t("${key}")`);
    }
  });
});
