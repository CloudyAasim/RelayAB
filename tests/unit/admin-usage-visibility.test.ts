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
const USAGE_PAGE = readFileSync(join(ROOT, "src/app/(admin)/admin/usage/page.tsx"), "utf-8");
const DICT = readFileSync(join(ROOT, "src/lib/i18n/dict.ts"), "utf-8");

describe("admin overview: recent usage table", () => {
  it("reads recent usage across keys", () => {
    expect(PAGE).toContain("listRecentUsage");
    expect(USAGE).toContain("export async function listRecentUsage");
  });

  it("renders billing state per recent request row", () => {
    expect(PAGE).toContain('t("admin.overview.billingEstimated")');
    expect(PAGE).toContain('t("admin.overview.billingMeasured")');
    expect(PAGE).toContain('t("admin.overview.billingFailed")');
    expect(PAGE).toContain("row.model");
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

  it("is a panel: data strip + grouped nav, no tables in cards", () => {
    expect(PAGE).toContain("<PanelNavTile");
    expect(PAGE).toContain("rounded-lg border border-border bg-card px-4 py-3");
    expect(PAGE).toContain('href="/admin/accounts/users"');
    expect(PAGE).toContain('href="/admin/providers"');
    expect(PAGE).not.toContain("<Table");
    expect(PAGE).not.toContain("<Card>");
    expect(PAGE).toContain("max-w-[1200px]");
  });

  it("renders real rows, never placeholder blanks", () => {
    // Five empty &nbsp; rows were filler that read as data; the panes now map
    // the rows they actually read and show an empty state when there are none.
    expect(PAGE).not.toContain("const ROW");
    expect(PAGE).not.toContain("&nbsp;");
    expect(PAGE).not.toContain("hover:bg-transparent");
    expect(PAGE).toContain("newestUser");
    expect(PAGE).toContain("recentUsage.map");
  });

  it("reads a bounded recent window and shows an empty state when none", () => {
    expect(PAGE).toMatch(/const RECENT_USERS = \d+;/);
    expect(PAGE).toMatch(/const RECENT_REQUESTS = \d+;/);
    expect(PAGE).toContain("listRecentUsers(RECENT_USERS)");
    expect(PAGE).toContain("listRecentUsage(usageKeyIds, { limit })");
    expect(PAGE).toContain("admin.overview.emptyUsage");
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

describe("admin overview: panel task layout", () => {
  it("names the task once and reaches every admin destination by link", () => {
    expect((PAGE.match(/<h1/g) ?? []).length).toBe(1);
    for (const href of [
      "/admin/accounts/users",
      "/admin/accounts/groups",
      "/admin/accounts/keys",
      "/admin/providers",
      "/admin/providers/media",
      "/admin/providers/search",
      "/admin/providers/other",
      "/admin/providers/plans",
      "/admin/model-notes",
      "/admin/announcements",
      "/admin/docs",
      "/admin/settings",
    ]) {
      expect(PAGE, href).toContain('href: "' + href + '"');
    }
    // Usage is a data-strip cell: a genuine total that links to the report.
    expect(PAGE).toContain('href="/admin/usage"');
  });
});

describe("scope: overview keeps real stats, the usage view owns the report", () => {
  it("admin/usage owns the report and filters; overview only summarises", () => {
    expect(USAGE_PAGE).toContain("<UsageReportView");
    expect(USAGE_PAGE).toContain("UsageFilterToggle");
    expect(PAGE).toContain("recentUsers");
    expect(PAGE).not.toContain("<UsageReportView");
  });
});
