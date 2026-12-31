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

  it("puts both tables in one card, side by side from xl", () => {
    // Two full-width cards stacked were a band of empty card on both sides of
    // every short row. One card, two panes: the tables share the width and
    // their reserved row counts make them end together. The pair only pairs
    // from `xl` — at `lg` each pane is too narrow for a timestamp, a model
    // name, a figure and a badge.
    expect(PAGE.match(/<Card>/g)?.length).toBe(1);
    expect(PAGE).toContain("xl:grid-cols-2");
    expect(PAGE).toContain("xl:divide-x");
    // The panes are divided by a rule, not stretched to match each other by
    // the grid: `items-stretch` and a full-height column each reintroduce the
    // blank card the merge removed.
    expect(PAGE).not.toContain("lg:grid-cols-2");
    expect(PAGE).not.toContain("items-stretch");
    expect(PAGE).not.toContain("flex h-full flex-col");
    expect(PAGE).not.toContain("items-start");
  });

  it("renders real rows, never placeholder blanks", () => {
    // Five empty &nbsp; rows were filler that read as data; the panes now map
    // the rows they actually read and show an empty state when there are none.
    expect(PAGE).not.toContain("const ROW");
    expect(PAGE).not.toContain("&nbsp;");
    expect(PAGE).not.toContain("hover:bg-transparent");
    expect(PAGE).toContain("recentUsers.map");
    expect(PAGE).toContain("recentUsage.map");
  });

  it("reads a bounded recent window and shows an empty state when none", () => {
    expect(PAGE).toMatch(/const RECENT_USERS = \d+;/);
    expect(PAGE).toMatch(/const RECENT_REQUESTS = \d+;/);
    expect(PAGE).toContain("listRecentUsers(RECENT_USERS)");
    expect(PAGE).toContain("listRecentUsage(usageKeyIds, { limit })");
    expect(PAGE).toContain("<EmptyState");
    expect(PAGE).not.toContain("Array.from({ length: RECENT_USERS }");
    expect(PAGE).not.toContain("Array.from({ length: RECENT_REQUESTS }");
  });

  it("counts active keys by the gateway status, not the stored switch", () => {
    expect(PAGE).toContain('keyStatus(k) === "enabled"');
    expect(PAGE).not.toContain("keys.filter((k) => k.enabled)");
  });

  it("reads the true user total and the newest accounts from dedicated queries", () => {
    expect(PAGE).toContain("countUsers()");
    expect(PAGE).toContain("listRecentUsers(RECENT_USERS)");
    expect(PAGE).not.toContain("listUsers({ limit: 200 })");
  });

  it("never forges a zero from a failed read", () => {
    expect(PAGE).toContain("UsageSummary | null");
    expect(PAGE).toContain('value ?? "—"');
    expect(PAGE).toContain("admin.overview.totalsUnavailable");
  });

  it("carries no note strip under the totals", () => {
    // The three labelled notes were a second row of readouts under six
    // figures, and the strip read as the header row of a broken table. The
    // overview is one row of figures and two tables now.
    expect(PAGE).not.toContain("justify-between");
    expect(PAGE).not.toContain("border-t border-border");
    expect(PAGE).not.toContain("hitRate");
    expect(PAGE).not.toContain("admin.overview.usageCache");
  });

  it("states each figure once", () => {
    // The credit total and the key count used to be a stat tile each and then
    // again inside 「用量汇总」. One surface, one rendering.
    expect(PAGE.match(/formatCredits\(lifetime\.creditsUsed, locale\)/g)?.length).toBe(1);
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
      "admin.overview.recentUsers",
      "admin.overview.recentUsageModel",
      "admin.overview.recentUsageCredits",
    ]) {
      const occurrences = DICT.split(`"${key}":`).length - 1;
      expect(occurrences, `${key} should exist in zh-CN and en`).toBe(2);
      expect(PAGE).toContain(`t("${key}")`);
    }
  });

  it("has no key left for the readouts the merge removed", () => {
    // The cache, the token split and the image count left the overview with
    // the note strip; the per-row token count left with the fifth column. The
    // cache figure is on the user dashboard, where the trend it explains lives.
    for (const key of [
      "admin.overview.usageCache",
      "admin.overview.usageTokenSplit",
      "admin.overview.usageImages",
      "admin.overview.recentUsageTokens",
    ]) {
      expect(DICT, `"${key}" is no longer used by anything`).not.toContain(`"${key}":`);
      expect(PAGE, `"${key}" is no longer rendered`).not.toContain(`t("${key}")`);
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

describe("admin overview: switchboard task layout", () => {
  it("names the task, states its scope, and puts tools above the work", () => {
    expect(PAGE).toContain('className="switchboard"');
    expect(PAGE).toContain('className="sb-title"');
    expect(PAGE).toContain('className="sb-scope text-sm"');
    expect(PAGE).toContain('className="sb-tools"');
    expect(PAGE).toContain('className="sb-work"');
    // One h1 names the task; the scope line carries the inventory status.
    expect((PAGE.match(/<h1/g) ?? []).length).toBe(1);
  });
});
