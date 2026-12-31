/**
 * tests/unit/dashboard-mobile.test.ts
 *
 * Narrow-screen dashboard guards (390/320): the key list is a vertical list on
 * phones with the status inline and the action at the row's edge — no sideways
 * scroll and no sticky column covering the status. An uncreated assistant
 * credential is one independent lightweight entry, not a blank table row, and
 * the count matches the entity rows. A zero balance with no authorised plan
 * says to contact an admin instead of opening an empty plans page.
 */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AllocationSummary } from "@/app/(user)/dashboard/AllocationSummary";
import { DICTS } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");
const dashboard = read("src", "app", "(user)", "dashboard", "page.tsx");
const entry = read("src", "app", "(user)", "dashboard", "AssistantCreateEntry.tsx");
const landing = read("src", "app", "page.tsx");

describe("phone key list: status inline, action reachable, no sticky cover", () => {
  it("renders a vertical list on phones and the ledger table from md", () => {
    expect(dashboard).toContain('className="divide-y divide-border rounded-lg border border-border bg-card md:hidden"');
    expect(dashboard).toContain('className="hidden overflow-x-auto border-y border-border md:block"');
  });

  it("puts the status badge inline in each phone row", () => {
    const list = dashboard.match(/<ul className="divide-y[\s\S]*?<\/ul>/)?.[0] ?? "";
    expect(list).toBeTruthy();
    expect((list.match(/<KeyStatusBadge/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(list).toContain("break-words");
  });

  it("does not hide status behind a sticky action column", () => {
    expect(dashboard).not.toContain("sticky right-0");
  });
});

describe("uncreated assistant: independent entry, count matches entity rows", () => {
  it("shows one lightweight entry outside the list, not a blank row", () => {
    expect(dashboard).toContain("{!assistantCredential && <AssistantCreateEntry />}");
    expect(entry).toContain("useCredentialStore()");
    expect(entry).not.toContain("MoreHorizontal");
    expect(entry).not.toContain("dismissPrompt");
    expect(entry).toContain('t("dashboard.assistantKey.promptTitle")');
    expect((entry.match(/<Button/g) ?? []).length).toBe(1);
    expect(entry).not.toContain("dashboard.assistantKey.goAssistant");
    expect(entry).not.toContain("dashboard.assistantKey.rowHintMissing");
    // The single action still creates/enables for real and can report failure.
    expect(entry).toContain("mutate(action)");
    expect(entry).toContain("role=\"alert\"");
  });

  it("counts only real keys plus a created credential", () => {
    expect(dashboard).toContain("keys.length + (assistantCredential ? 1 : 0)");
    // The table/list assistant row exists only once the credential exists.
    expect(dashboard).toContain("{assistantCredential && (");
  });
});

describe("zero balance next step depends on authorised plans", () => {
  const base = { quotaType: "credits" as const, allowedModels: null, modelGroups: [] };

  it("with no plan, says to contact an admin rather than opening empty plans", () => {
    const html = renderToStaticMarkup(h(AllocationSummary, { ...base, quotaLimit: 0, quotaUsed: 0, hasPlans: false }));
    expect(html).toContain(DICTS["zh-CN"]["dashboard.pool.none"]);
    expect(html).toContain(DICTS["zh-CN"]["dashboard.pool.contactAdmin"]);
    expect(html).not.toContain(DICTS["zh-CN"]["dashboard.pool.noneHint"]);
    expect(html).not.toContain('href="/dashboard/plans"');
  });

  it("with a plan, offers the plans page", () => {
    const html = renderToStaticMarkup(h(AllocationSummary, { ...base, quotaLimit: 0, quotaUsed: 0, hasPlans: true }));
    expect(html).toContain(DICTS["zh-CN"]["dashboard.pool.none"]);
    expect(html).not.toContain(DICTS["zh-CN"]["dashboard.pool.noneHint"]);
    expect(html).toContain('href="/dashboard/plans"');
  });

  it("the dashboard passes the real grant, not a hardcoded link", () => {
    expect(dashboard).toContain("hasPlans={hasPlans}");
    expect(dashboard).toContain("!isLocalPlan(p) && (fullUser?.allowedPlans ?? []).includes(p.id)");
    expect(dashboard).toContain("listPlans({ enabledOnly: true })");
  });
});

describe("landing title does not strand a trailing orphan", () => {
  it("balances the headline wrap", () => {
    expect(landing).toContain("[text-wrap:balance]");
  });
});

describe("workbench: single workspace, tabs, honest ordering", () => {
  it("drops the greeting for a single-layer workspace title", () => {
    expect(dashboard).toContain("{t(\"dashboard.title\")}");
    expect(dashboard).not.toContain("dashboard.welcome");
  });
  it("splits Key / Usage via route links and keeps filters when returning", () => {
    expect(dashboard).toContain('first(sp.tab) === "usage" ? "usage" : "key"');
    expect(dashboard).toContain('<nav aria-label={t("dashboard.tabs.label")}');
    expect(dashboard).toContain('aria-current={tab === option.id ? "page" : undefined}');
    expect(dashboard).not.toContain('role="tablist"');
    expect(dashboard).not.toContain("aria-selected");
    expect(dashboard).toContain("tabHref(option.id)");
    expect(dashboard).toContain('{tab === "key" && (');
    expect(dashboard).toContain('{tab === "usage" && (');
    expect(dashboard).toContain('q.set("tab", target)');
    expect(dashboard).toContain("const usageParamsPresent =");
    expect(dashboard).toContain("if (usageParamsPresent)");
  });
  it("removes duplicate visible headings while keeping labelled sections", () => {
    expect(dashboard).toContain('<h3 id="dashboard-keys-heading" className="sr-only">');
    expect(dashboard).toContain('<h3 id="dashboard-usage-heading" className="sr-only">');
    expect(dashboard).not.toContain('id="dashboard-keys-heading" className="text-2xl');
    expect(dashboard).not.toContain('id="dashboard-usage-heading" className="text-2xl');
  });
  it("orders real keys by serviceability then recent use", () => {
    expect(dashboard).toContain("const sortedKeys = [...keys].sort");
    expect(dashboard).toContain('keyStatus(k) === "enabled" ? 0 : 1');
    expect(dashboard).toContain("rows={sortedKeys.map((k) => (");
  });

  it("defines the tab and compact workbench copy in both locales", () => {
    for (const locale of ["zh-CN", "en"] as const) {
      for (const key of [
        "dashboard.title",
        "dashboard.tabs.label",
        "dashboard.tab.keys",
        "dashboard.tab.usage",
        "dashboard.pool.none",
        "dashboard.pool.contactAdmin",
        "dashboard.pool.viewPlans",
        "dashboard.assistantKey.promptTitle",
        "dashboard.assistantKey.rowCreate",
      ]) {
        expect(DICTS[locale][key], `${locale} is missing ${key}`).toBeTruthy();
      }
    }
  });
});
