/**
 * tests/unit/admin-mobile-lists.test.ts
 *
 * Phase-2: admin lists read as summary rows on a phone (no sticky column cutting
 * a desktop table), secondary fields fold into a native details cell, sub-nav
 * scrolls instead of fragmenting at 320/English, the overview stays readable,
 * and the worktop 更多 is grouped by function with safe-area padding.
 */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MobileRowDetail, DetailItem } from "@/components/shared/MobileRowDetail";
import { MORE_GROUPS } from "@/lib/navigation";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");
const SHELL = read("src", "components", "layouts", "AuthenticatedLayout.tsx");

const LISTS = [
  ["src", "features", "admin", "users", "UsersPage.tsx"],
  ["src", "features", "admin", "keys", "KeysPage.tsx"],
  ["src", "features", "admin", "groups", "GroupsList.tsx"],
  ["src", "features", "admin", "providers", "media", "MediaProvidersPage.tsx"],
  ["src", "features", "admin", "providers", "search", "SearchProvidersPage.tsx"],
  ["src", "features", "admin", "providers", "other", "OtherProvidersPage.tsx"],
  ["src", "features", "admin", "providers", "plans", "PlansPage.tsx"],
] as const;

describe("phone lists are summary rows, not cut desktop tables", () => {
  it("no sticky action column remains in admin lists", () => {
    for (const f of LISTS) expect(read(...f), f.join("/")).not.toContain("sticky right-0");
  });

  it("secondary columns fold away on phones; users/keys expand via details", () => {
    for (const f of LISTS) expect(read(...f), f.join("/")).toMatch(/(md|lg|xl):table-cell/);
    for (const f of LISTS) expect(read(...f), f.join("/")).toContain("<MobileRowDetail>");
  });

  it("MobileRowDetail is a single native details cell (one DOM, browser-owned focus)", () => {
    const html = renderToStaticMarkup(
      h(MobileRowDetail, null, h(DetailItem, { label: "分组", children: "默认" })),
    );
    expect(html).toContain("<details");
    expect(html).toContain("<summary");
    expect(html).toContain("md:hidden");
    expect(html).toContain("分组");
  });
});

describe("sub-navigation survives 320 and English", () => {
  it("accounts and providers tabs scroll on one row instead of wrapping", () => {
    expect(read("src", "components", "admin", "AccountsShell.tsx")).toContain("overflow-x-auto");
    expect(read("src", "components", "admin", "ProvidersShell.tsx")).toContain("overflow-x-auto");
    expect(read("src", "components", "admin", "AccountsShell.tsx")).not.toContain("flex-wrap");
    expect(read("src", "components", "admin", "ProvidersShell.tsx")).not.toContain("flex-wrap");
  });
});

describe("overview stays readable on a phone", () => {
  const page = read("src", "app", "(admin)", "admin", "page.tsx");
  it("lifetime totals are a compact band, not a vertical wall", () => {
    expect(page).toContain("grid grid-cols-3");
  });
  it("timestamps fold away on the narrowest screens", () => {
    expect(page).toContain("hidden whitespace-nowrap sm:table-cell");
  });
});

describe("worktop 更多 grouped, safe-area, immersive desktop entry", () => {
  it("groups the admin directory by function (14 entries, 4 clusters)", () => {
    const admin = MORE_GROUPS.admin;
    expect(admin.length).toBe(4);
    expect(admin.reduce((n, g) => n + g.hrefs.length, 0)).toBe(14);
    expect(SHELL).toContain("MORE_GROUPS[space].map");
  });
  it("keeps vertical gaps on the 4px grid and pads for the safe area", () => {
    expect(SHELL).not.toContain("space-y-0.5");
    expect(SHELL).toContain("pb-[calc(4rem+env(safe-area-inset-bottom))]");
  });
  it("immersive routes keep a 更多 entry on desktop too", () => {
    expect(SHELL).toContain('immersive ? "inline-flex" : "hidden md:inline-flex"');
  });
});

describe("screenshot scenario opens the directory explicitly", () => {
  it("sidebar-panel scene clicks 更多 and asserts the directory", () => {
    const script = read("scripts", "ui-screenshots.cjs");
    expect(script).toContain('name: /^(更多|More)$/');
    expect(script).toContain("更多 directory did not open");
  });
});

describe("blocked-round: unified stacked ledger, correct labels, reachable fields", () => {
  const globals = read("src", "app", "globals.css");
  it("below md the admin ledger stacks full-width with a visually-hidden head", () => {
    expect(globals).toContain("@media (max-width: 767px)");
    expect(globals).toContain(".admin-stack thead");
    expect(globals).toContain("clip: rect(0 0 0 0)");
    expect(globals).toContain(".admin-stack tr");
    expect(globals).toContain("grid-template-areas");
    expect(globals).toContain('"name name"');
    expect(globals).toContain('"status status"');
    expect(globals).toContain('"actions actions"');
    expect(globals).toContain('.admin-stack td[data-role="actions"] { grid-area: actions; display: flex; flex-wrap: wrap;');
    expect(globals).toContain(".admin-stack td:not([data-role]) { display: none; }");
    expect(globals).toContain(".admin-stack td[data-secondary] { display: none; }");
  });
  it("every admin entity list opts into the stack and tags name/status/actions", () => {
    for (const f of LISTS) {
      const src = read(...f);
      expect(src, f.join("/")).toContain("admin-stack");
      expect(src, f.join("/")).toContain('data-role="name"');
      expect(src, f.join("/")).toContain('data-role="actions"');
    }
  });
  it("details span the row and secondary fields stay reachable, never widened", () => {
    const detail = read("src", "components", "shared", "MobileRowDetail.tsx");
    expect(detail).toContain('data-role="detail"');
    expect(detail).toContain("break-words");
    expect(globals).toContain('.admin-stack td[data-role="detail"] { grid-area: detail; }');
    expect(globals).toContain("overflow-wrap: anywhere");
  });
  it("users createdAt is labelled created, not last-used; detail keys exist", () => {
    const users = read("src", "features", "admin", "users", "UsersPage.tsx");
    expect(users).toContain('label={t("admin.users.createdAt")}');
    expect(users).not.toContain('label={t("dashboard.table.lastUsed")}');
    const dict = read("src", "lib", "i18n", "dict.ts");
    for (const k of ["admin.users.createdAt", "admin.groups.column.members", "admin.groups.column.models", "admin.groups.column.searchServices", "admin.groups.column.plans", "admin.mediaProviders.capabilities", "admin.mediaProviders.baseUrl", "admin.providers.table.models", "admin.plans.localType", "admin.plans.localModel", "admin.plans.pool", "admin.plans.kind", "admin.plans.baseUrl", "admin.plans.endpoint", "admin.searchProviders.serviceId", "admin.searchProviders.kind", "admin.searchProviders.baseUrl", "admin.searchProviders.creditsPerCall", "admin.users.allocation.quota", "admin.users.allocation.models", "admin.users.allocation.maxActiveKeys"]) {
      expect(dict, k).toContain('"' + k + '":');
    }
  });
  it("text providers main list is stacked with details and reachable actions", () => {
    const prov = read("src", "app", "(admin)", "admin", "providers", "page.tsx");
    expect(prov).toContain("admin-stack");
    expect(prov).toContain('data-role="name"');
    expect(prov).toContain('data-role="actions"');
    expect(prov).toContain("<MobileRowDetail>");
  });
  it("group header rows span the full stacked row", () => {
    const keys = read("src", "features", "admin", "keys", "KeysPage.tsx");
    expect(keys).toContain('<TD data-role="detail" className="text-muted-foreground">');
  });
  it("announcements are untouched by the stack", () => {
    expect(read("src", "app", "(admin)", "admin", "announcements", "page.tsx")).not.toContain("admin-stack");
  });
});

describe("release QA: precise clipping detection, status never squeezed", () => {
  const script = read("scripts", "ui-screenshots.cjs");
  const globals = read("src", "app", "globals.css");
  it("ignores clip-hidden ancestors and judges icon-only controls by the icon", () => {
    expect(script).toContain("clippedAncestor");
    expect(script).toContain('rect(0px,0px,0px,0px)');
    expect(script).toContain('el.querySelector("svg, img")');
    expect(script).toContain("hasText");
    // no raw cell text is emitted (secrets stay out of problems.txt)
    expect(script).not.toContain('el.textContent || "").trim().slice');
  });
  it("status and actions each get their own full row so 320 never squeezes status", () => {
    expect(globals).toContain('"status status"');
    expect(globals).toContain('"actions actions"');
    expect(globals).toContain('.admin-stack td[data-role="actions"] > div { flex-wrap: wrap; }');
  });
});
