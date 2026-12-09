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

describe("admin overview: fixed-height panels", () => {
  it("takes its lifetime totals from the cached aggregate", () => {
    expect(PAGE).toContain("sumAllTimeCached(usageKeyIds)");
    expect(PAGE).toContain("lifetime.creditsUsed");
    expect(PAGE).toContain("lifetime.totalTokens");
    expect(PAGE).toContain("lifetime.requests");
  });

  it("stacks its cards full width instead of pairing them", () => {
    // Side by side the pair had to share one height, so one of them always
    // ended in a pane of blank card. Stacked, each card is its own height.
    expect(PAGE).not.toContain("lg:grid-cols-2");
    expect(PAGE).not.toContain("items-stretch");
    expect(PAGE).not.toContain("flex h-full flex-col");
    expect(PAGE).not.toContain("items-start");
    expect(PAGE.match(/<Card className="mt-6">/g)?.length).toBe(2);
  });

  it("reserves a fixed number of rows in each table", () => {
    // The panels keep their height because the row count is a constant, not a
    // property of the data: empty slots render a `&nbsp;` to hold the row.
    expect(PAGE).toMatch(/const RECENT_USERS = \d+;/);
    expect(PAGE).toMatch(/const RECENT_REQUESTS = \d+;/);
    expect(PAGE).toContain("Array.from({ length: RECENT_USERS }");
    expect(PAGE).toContain("Array.from({ length: RECENT_REQUESTS }");
    expect(PAGE.match(/<TD>&nbsp;<\/TD>/g)?.length).toBe(3);
    expect(PAGE).toContain("<TD className=\"whitespace-nowrap\">&nbsp;</TD>");
    // A reserved row must not light up under the pointer.
    expect(PAGE.match(/hover:bg-transparent/g)?.length).toBe(2);
    expect(PAGE.match(/aria-hidden/g)?.length).toBe(2);
  });

  it("keeps each note's label next to its value", () => {
    // Stretched across the full cell, 「缓存命中率」 and 「98%」 stood a third of
    // the card apart and the strip read as the header row of a broken table.
    expect(PAGE).not.toContain("justify-between");
    expect(PAGE).toMatch(/mt-4 grid grid-cols-1 [^"]*sm:grid-cols-3/);
    expect(PAGE).toContain('<div key={note.label} className="flex items-baseline gap-2">');
  });

  it("states each figure once", () => {
    // The credit total and the key count used to be a stat tile each and then
    // again inside 「用量汇总」. One surface, one rendering.
    expect(PAGE.match(/formatCredits\(lifetime\.creditsUsed\)/g)?.length).toBe(1);
    expect(PAGE.match(/keys\.length/g)?.length).toBe(1);
    for (const key of [
      "admin.overview.usage",
      "admin.stat.credits",
      "admin.stat.apiKeys",
    ]) {
      expect(DICT, `"${key}" was merged away`).not.toContain(`"${key}":`);
    }
  });

  it("localizes every key the layout uses", () => {
    for (const key of [
      "admin.stat.users",
      "admin.stat.providers",
      "admin.stat.requests",
      "admin.overview.usageTotalTokens",
      "admin.overview.usageTotalCredits",
      "admin.overview.usageActiveKeys",
      "admin.overview.usageCache",
      "admin.overview.usageTokenSplit",
      "admin.overview.usageImages",
      "admin.overview.recentUsers",
    ]) {
      const occurrences = DICT.split(`"${key}":`).length - 1;
      expect(occurrences, `${key} should exist in zh-CN and en`).toBe(2);
      expect(PAGE).toContain(`t("${key}")`);
    }
  });

  it("has no hint text left for the quiet usage readouts", () => {
    // The three readouts under the totals are a label and a figure. The hints
    // that explained them turned the card into prose, so they are gone along
    // with their dictionaries, including the fallback for an unreported rate.
    for (const key of [
      "admin.overview.usageCacheHint",
      "admin.overview.usageCacheUnreported",
      "admin.overview.usageTokenSplitHint",
      "admin.overview.usageImagesHint",
    ]) {
      expect(DICT, `"${key}" is no longer used by anything`).not.toContain(`"${key}":`);
    }
    expect(PAGE).not.toContain("note.hint");
  });

  it("has no key left for the trend and ranking blocks that were removed", () => {
    for (const key of [
      "admin.overview.trend",
      "admin.overview.trendLink",
      "admin.overview.trendCredits",
      "admin.overview.trendTokens",
      "admin.overview.trendRequests",
      "admin.overview.topModels",
      "admin.overview.topProviders",
      "admin.overview.removedProvider",
      "admin.overview.recentUsersEmptyDescription",
    ]) {
      expect(DICT, `"${key}" is no longer used by anything`).not.toContain(`"${key}":`);
    }
  });
});
