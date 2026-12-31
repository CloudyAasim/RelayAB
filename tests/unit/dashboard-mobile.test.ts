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
    expect(html).toContain(DICTS["zh-CN"]["dashboard.pool.contactAdmin"]);
    expect(html).not.toContain('href="/dashboard/plans"');
  });

  it("with a plan, offers the plans page", () => {
    const html = renderToStaticMarkup(h(AllocationSummary, { ...base, quotaLimit: 0, quotaUsed: 0, hasPlans: true }));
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