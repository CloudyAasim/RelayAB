/**
 * tests/unit/nav-worktop.test.ts
 *
 * Phase-1 worktop navigation: one compact horizontal bar + labelled mobile tab
 * bar replace the sidebar; the current space's four primaries are pinned, every
 * other destination lives in the 更多 directory and ⌘K; spaces are isolated so a
 * normal user never sees admin; immersive routes drop the mobile tab bar.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  USER_NAV,
  ADMIN_NAV,
  primaryItems,
  sectionsForSpace,
  spaceForPath,
  flattenNav,
  directorySections,
  MORE_GROUPS,
  PERSONAL_PRIMARY_HREFS,
  ADMIN_PRIMARY_HREFS,
} from "@/lib/navigation";
import { DICTS } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");
const SHELL = read("src", "components", "layouts", "AuthenticatedLayout.tsx");
const HEADER = read("src", "components", "shared", "PageHeader.tsx");

describe("worktop primary destinations", () => {
  it("pins four personal and four admin primaries in priority order", () => {
    expect(primaryItems("personal").map((i) => i.href)).toEqual(PERSONAL_PRIMARY_HREFS);
    expect(primaryItems("admin").map((i) => i.href)).toEqual(ADMIN_PRIMARY_HREFS);
    expect(PERSONAL_PRIMARY_HREFS).toEqual(["/dashboard", "/dashboard/models", "/dashboard/assistant", "/dashboard/docs"]);
    expect(ADMIN_PRIMARY_HREFS).toEqual(["/admin", "/admin/accounts/users", "/admin/providers", "/admin/usage"]);
  });

  it("derives the space from the route prefix", () => {
    expect(spaceForPath("/admin/accounts/users")).toBe("admin");
    expect(spaceForPath("/dashboard/plans")).toBe("personal");
    expect(spaceForPath(null)).toBe("personal");
  });
});

describe("space isolation and complete directory", () => {
  it("a normal user's directory exposes no admin destination", () => {
    const hrefs = flattenNav(sectionsForSpace("personal")).map((i) => i.href);
    expect(hrefs.some((h) => h.startsWith("/admin"))).toBe(false);
    expect(USER_NAV.every((s) => s.items.every((i) => !i.href.startsWith("/admin")))).toBe(true);
  });

  it("the admin space directory is the admin group, not the personal list", () => {
    const sections = sectionsForSpace("admin");
    expect(sections.map((s) => s.labelKey)).toEqual(["nav.sidebar.admin"]);
    const hrefs = flattenNav(sections).map((i) => i.href);
    expect(hrefs).toContain("/admin/model-notes");
    expect(hrefs).toContain("/admin/settings");
    expect(hrefs).not.toContain("/dashboard");
  });

  it("every destination incl. subpage hubs is in the directory and palette source", () => {
    const admin = flattenNav(sectionsForSpace("admin")).map((i) => i.href);
    for (const h of ["/admin", "/admin/usage", "/admin/accounts/users", "/admin/providers", "/admin/model-notes", "/admin/announcements", "/admin/docs", "/admin/settings"]) {
      expect(admin, h).toContain(h);
    }
    const personal = flattenNav(sectionsForSpace("personal")).map((i) => i.href);
    for (const h of ["/dashboard", "/dashboard/plans", "/dashboard/assistant", "/dashboard/models", "/dashboard/announcements", "/dashboard/docs", "/dashboard/settings"]) {
      expect(personal, h).toContain(h);
    }
    // provider/account hubs carry their subroutes for accurate highlighting.
    const providers = flattenNav(ADMIN_NAV).find((i) => i.href === "/admin/providers");
    expect(providers?.altHrefs).toContain("/admin/providers/media");
  });
});

describe("the shell wires the worktop", () => {
  it("switches workspace only for admins", () => {
    expect(SHELL).toContain("const canSwitch = role === \"admin\";");
    expect(SHELL).toContain("{canSwitch && (");
    expect(SHELL).toContain("nav.workspace.personal");
    expect(SHELL).toContain("nav.workspace.admin");
  });

  it("mobile tab bar shows four labelled primaries plus more, safe-area aware", () => {
    expect(SHELL).toContain("grid grid-cols-5");
    expect(SHELL).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(SHELL).toContain("md:hidden");
    expect(SHELL).toContain("nav.more");
  });

  it("immersive routes drop the tab bar; more is a focus-managed panel", () => {
    expect(SHELL).toContain("const immersive = EDGE_TO_EDGE_ROUTES.has(pathname);");
    expect(SHELL).toContain("{!immersive && (");
    expect(SHELL).toContain("<Modal open={moreOpen} onOpenChange={(o) => (o ? setMoreOpen(true) : closeMore())}>");
    expect(SHELL).toContain("nav.moreTitle");
  });

  it("keeps quick jump, account and the announcement indicator", () => {
    expect(SHELL).toContain("⌘K");
    expect(SHELL).toContain("<UserMenu");
    expect(SHELL).toContain("Megaphone");
  });

  it("page header is a single layer of title + actions", () => {
    expect(HEADER).toContain("flex flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2");
    expect(HEADER).not.toContain("max-w-2xl text-sm leading-relaxed");
  });

  it("nav copy exists in both locales", () => {
    for (const key of ["nav.workspace.label", "nav.workspace.personal", "nav.workspace.admin", "nav.primary", "nav.more", "nav.moreTitle"]) {
      expect(DICTS["zh-CN"][key], key).toBeTruthy();
      expect(DICTS.en[key], key).toBeTruthy();
    }
  });
});

describe("review round: subpages, single active, no duplicate more, legible mobile", () => {
  it("directory and palette reach subpages directly, each href once", () => {
    const admin = flattenNav(directorySections("admin")).map((i) => i.href);
    for (const h of ["/admin/accounts/groups", "/admin/accounts/keys", "/admin/providers/media", "/admin/providers/search", "/admin/providers/other", "/admin/providers/plans"]) {
      expect(admin, h).toContain(h);
    }
    expect(new Set(admin).size).toBe(admin.length);
  });

  it("subpage entries are exact so a hub never double-highlights", () => {
    const items = flattenNav(directorySections("admin"));
    for (const h of ["/admin/providers", "/admin/providers/media", "/admin/accounts/users", "/admin/accounts/groups"]) {
      expect(items.find((i) => i.href === h)?.exact, h).toBe(true);
    }
  });

  it("mobile has one more entry; immersive keeps a labelled top-bar entry", () => {
    expect(SHELL).toContain('aria-label={t("nav.more")}');
    expect(SHELL).toContain('immersive ? "inline-flex" : "hidden md:inline-flex"');
  });

  it("returns focus to the More trigger on close/Escape and sizes desktop targets", () => {
    expect(SHELL).toContain("moreTriggerRef");
    expect(SHELL).toContain("moreTriggerRef.current?.focus();");
    expect(SHELL).toContain('if (event.key === "Escape") closeMore();');
    expect(SHELL).toContain("inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm");
    expect(SHELL).toContain("inline-flex h-10 items-center rounded px-2.5 text-xs font-medium transition-colors md:h-8");
  });

  it("mobile tab labels are at least 12px and bottom padding survives sm", () => {
    expect(SHELL).not.toContain("text-[11px]");
    expect(SHELL).toContain("sm:pb-[calc(4rem+env(safe-area-inset-bottom))]");
  });
});

describe("QA round: grouped directory, 40px targets, no clipped labels", () => {
  it("personal directory groups into workbench / dev / help", () => {
    const personal = MORE_GROUPS.personal;
    expect(personal.map((g) => g.labelKey)).toEqual(["nav.group.workbench", "nav.group.dev", "nav.group.help"]);
    expect(personal.reduce((n, g) => n + g.hrefs.length, 0)).toBe(7);
  });
  it("workspace switch and bar controls are >=40px on phones", () => {
    expect(SHELL).toContain("inline-flex h-10 items-center rounded px-2.5 text-xs font-medium transition-colors md:h-8");
  });
  it("tab labels wrap instead of clipping; primary text yields to icons until xl", () => {
    expect(SHELL).toContain("max-w-full whitespace-nowrap text-center");
    expect(SHELL).toContain("nav.mobile.home");
    expect(SHELL).toContain("nav.mobile.assistant");
    expect(SHELL).toContain("hidden whitespace-nowrap md:inline");
    expect(SHELL).toContain('xl:inline">⌘K');
  });
});

describe("QA round 3: 320px bar fits, switch lives in More, labels never clip", () => {
  it("the workspace switch is only in the More panel, not the crowded bar", () => {
    expect((SHELL.match(/\{workspaceSwitch\}/g) ?? []).length).toBe(1);
    expect(SHELL).toContain('<div className="flex items-center gap-2">{workspaceSwitch}</div>');
  });
  it("bar controls stay >=40px and tab labels wrap rather than clip", () => {
    expect(SHELL).toContain("inline-flex h-10 items-center rounded px-2.5 text-xs font-medium transition-colors md:h-8");
    expect(SHELL).toContain("max-w-full whitespace-nowrap text-center");
    expect(SHELL).toContain("nav.mobile.home");
    expect(SHELL).toContain("nav.mobile.assistant");
    expect(SHELL).not.toMatch(/<span className="max-w-full truncate">/);
  });
});
