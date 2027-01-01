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
  paletteNavItems,
  searchPaletteItems,
  stepPaletteIndex,
  quickJumpShortcutAllowed,
} from "@/lib/navigation";
import { DICTS, translate, type Locale } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");
const SHELL = read("src", "components", "layouts", "AuthenticatedLayout.tsx");
const NAV = read("src", "lib", "navigation.ts");
const HEADER = read("src", "components", "shared", "PageHeader.tsx");

const tIn = (locale: Locale) => (key: string) => translate(locale, key);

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
    expect(SHELL).toContain("{canSwitch &&");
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
    expect(SHELL).toContain('if (event.key === "Escape" && moreOpenRef.current && !commandOpenRef.current) {');
    expect(SHELL).toContain("inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm");
    expect(SHELL).toContain("inline-flex h-10 items-center rounded px-2.5 text-xs font-medium transition-colors md:h-8");
  });

  it("mobile tab labels are at least 12px and bottom padding survives sm", () => {
    expect(SHELL).not.toContain("text-[11px]");
    expect(SHELL).toContain("sm:pb-[calc(4rem+env(safe-area-inset-bottom))]");
  });
});

describe("QA round: grouped directory, 40px targets, no clipped labels", () => {
  it("More keeps folded / immersive-hidden primaries reachable plus secondary groups", () => {
    const personal = MORE_GROUPS.personal;
    expect(personal[0].labelKey).toBe("nav.group.primary");
    expect(personal[0].hrefs).toEqual(["/dashboard", "/dashboard/models", "/dashboard/assistant", "/dashboard/docs"]);
    expect(personal[1].hrefs).toContain("/dashboard/keys");
    expect(personal[1].hrefs).toContain("/dashboard/usage");
    expect(personal.reduce((n, g) => n + g.hrefs.length, 0)).toBe(9);
    expect(MORE_GROUPS.admin[0].hrefs).toContain("/admin/providers");
    const zh = paletteNavItems("personal", tIn("zh-CN"));
    expect(searchPaletteItems(zh, translate("zh-CN", "dashboard.tab.keys")).map((item) => item.href)).toContain("/dashboard/keys");
    expect(searchPaletteItems(zh, translate("zh-CN", "dashboard.tab.usage")).map((item) => item.href)).toContain("/dashboard/usage");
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
  it("workspace switch: one-step on desktop bar, inside More on phones", () => {
    expect((SHELL.match(/\{workspaceSwitch\}/g) ?? []).length).toBe(2);
    expect(SHELL).toContain('<div className="hidden shrink-0 md:flex">{workspaceSwitch}</div>');
    expect(SHELL).toContain('<div className="md:hidden">{workspaceSwitch}</div>');
  });
  it("bar controls stay >=40px and tab labels wrap rather than clip", () => {
    expect(SHELL).toContain("inline-flex h-10 items-center rounded px-2.5 text-xs font-medium transition-colors md:h-8");
    expect(SHELL).toContain("max-w-full whitespace-nowrap text-center");
    expect(SHELL).toContain("nav.mobile.home");
    expect(SHELL).toContain("nav.mobile.assistant");
    expect(SHELL).not.toMatch(/<span className="max-w-full truncate">/);
  });
});

describe("nav round 2: compact directory, secondary active, usable palette", () => {
  it("More is compact, secondary-only, switch on phones, active state kept", () => {
    expect(SHELL).toContain('className="max-w-md"');
    expect(SHELL).toContain('max-h-[70dvh] space-y-3 overflow-y-auto');
    expect(SHELL).toContain('className="grid grid-cols-2 gap-1"');
    expect(SHELL).toContain('{canSwitch && <div className="md:hidden">{workspaceSwitch}</div>}');
    expect(SHELL).toContain('aria-current={active ? "page" : undefined}');
    const secondary = MORE_GROUPS.admin.slice(1).flatMap((g) => g.hrefs);
    for (const p of ["/admin", "/admin/usage", "/admin/accounts/users", "/admin/providers"]) {
      expect(secondary).not.toContain(p);
    }
  });
  it("admin desktop sees the workspace and switches in one step; tablet keeps a current-page mark", () => {
    expect(SHELL).toContain('{canSwitch && <div className="hidden shrink-0 md:flex">{workspaceSwitch}</div>}');
    expect(SHELL).toContain("const index = primary.findIndex(isActive);");
    expect(SHELL).toContain("if (index < 2) return null;");
    expect(SHELL).toContain("hidden md:inline-block lg:hidden");
  });
  it("palette: group/path search, arrows, Enter, auto-scroll, IME guard, clean reopen", () => {
    expect(SHELL).toContain("searchPaletteItems(navItems, query)");
    expect(SHELL).toContain("paletteNavItems(space, t)");
    expect(SHELL).toContain("stepPaletteIndex(i, 1, paletteItems.length)");
    expect(SHELL).toContain("stepPaletteIndex(i, -1, paletteItems.length)");
    expect(SHELL).toContain("quickJumpShortcutAllowed(businessDialogCount, commandOpenRef.current)");
    expect(SHELL).toContain('event.key === "ArrowDown"');
    expect(SHELL).toContain('event.key === "ArrowUp"');
    expect(SHELL).toContain('event.key === "Enter"');
    expect(SHELL).toContain("event.nativeEvent.isComposing || event.keyCode === 229");
    expect(SHELL).toContain('scrollIntoView({ block: "nearest" })');
    expect(SHELL).toContain("aria-activedescendant");
    expect(SHELL).toContain('role="listbox"');
    expect(SHELL).toContain("if (commandOpen) {");
    expect(SHELL).toContain("if (paletteItems.length === 0) return;");
    expect(SHELL).not.toMatch(/setCommandOpen\(\(open\) => \{[\s\S]{0,80}?setMoreOpen/);
  });
  it("one layer at a time: opening either closes the other", () => {
    expect(SHELL).toContain("setMoreOpen(false);\n    setCommandOpen(true);");
    expect(SHELL).toContain("setCommandOpen(false);\n    setMoreOpen(true);");
  });
});

describe("palette search resolves real hubs, exact paths and keyboard layers", () => {
  const adminZh = paletteNavItems("admin", tIn("zh-CN"));
  const adminEn = paletteNavItems("admin", tIn("en"));
  const PROVIDER_HREFS = [
    "/admin/providers",
    "/admin/providers/media",
    "/admin/providers/search",
    "/admin/providers/other",
    "/admin/providers/plans",
  ];
  const ACCOUNT_HREFS = [
    "/admin/accounts/users",
    "/admin/accounts/groups",
    "/admin/accounts/keys",
  ];

  it("finds five provider rows and three account rows from their real hub words", () => {
    expect(searchPaletteItems(adminZh, "\u670d\u52a1\u5546").map((item) => item.href)).toEqual(
      PROVIDER_HREFS,
    );
    expect(searchPaletteItems(adminZh, "\u8d26\u53f7").map((item) => item.href)).toEqual(
      ACCOUNT_HREFS,
    );
  });

  it("matches Chinese and English word combinations and reasonable inflections", () => {
    for (const query of ["\u5a92\u4f53\u670d\u52a1\u5546", "\u670d\u52a1\u5546 \u5a92\u4f53"]) {
      expect(searchPaletteItems(adminZh, query).map((item) => item.href)).toEqual([
        "/admin/providers/media",
      ]);
    }
    for (const query of ["media providers", "providers media", "media provider", "provider media"]) {
      expect(searchPaletteItems(adminEn, query).map((item) => item.href)).toEqual([
        "/admin/providers/media",
      ]);
    }
    expect(searchPaletteItems(adminEn, "provider").map((item) => item.href)).toEqual(PROVIDER_HREFS);
    expect(searchPaletteItems(adminEn, "providers").map((item) => item.href)).toEqual(PROVIDER_HREFS);
    expect(searchPaletteItems(adminEn, "account").map((item) => item.href)).toEqual(ACCOUNT_HREFS);
    expect(searchPaletteItems(adminEn, "accounts").map((item) => item.href)).toEqual(ACCOUNT_HREFS);
  });

  it("uses the real SUBPAGES hub for children and same-address first items", () => {
    const providerHub = adminZh.find((item) => item.href === "/admin/providers");
    const media = adminZh.find((item) => item.href === "/admin/providers/media");
    const accountHub = adminZh.find((item) => item.href === "/admin/accounts/users");
    expect(providerHub?.parentLabel).toBe(translate("zh-CN", "nav.providers"));
    expect(media?.parentLabel).toBe(translate("zh-CN", "nav.providers"));
    expect(accountHub?.parentLabel).toBe(translate("zh-CN", "nav.accounts"));
  });

  it("prefers one exact full path and keeps every href unique", () => {
    expect(searchPaletteItems(adminZh, "/admin/providers").map((item) => item.href)).toEqual([
      "/admin/providers",
    ]);
    expect(searchPaletteItems(adminZh, "/admin/providers/").map((item) => item.href)).toEqual([
      "/admin/providers",
    ]);
    expect(searchPaletteItems(adminEn, "/admin/providers/media").map((item) => item.href)).toEqual([
      "/admin/providers/media",
    ]);
    expect(searchPaletteItems(adminEn, "admin/providers/media").map((item) => item.href)).toEqual([
      "/admin/providers/media",
    ]);
    const duplicates = searchPaletteItems([...adminZh, ...adminZh], "").map((item) => item.href);
    expect(new Set(duplicates).size).toBe(duplicates.length);
  });

  it("does not match the meaningless primary group word", () => {
    expect(searchPaletteItems(adminZh, "\u5e38\u7528")).toEqual([]);
    expect(searchPaletteItems(adminEn, "Frequent")).toEqual([]);
  });

  it("clamps arrow stepping and blocks Ctrl+K while a business dialog is open", () => {
    expect(stepPaletteIndex(0, 1, 3)).toBe(1);
    expect(stepPaletteIndex(2, 1, 3)).toBe(2);
    expect(stepPaletteIndex(0, -1, 3)).toBe(0);
    expect(stepPaletteIndex(0, 1, 0)).toBe(0);
    expect(quickJumpShortcutAllowed(0, false)).toBe(true);
    expect(quickJumpShortcutAllowed(1, false)).toBe(false);
    expect(quickJumpShortcutAllowed(1, true)).toBe(true);
    expect(SHELL).toContain('document.querySelectorAll(\'[role="dialog"]\')');
    expect(SHELL).toContain('dialog.hasAttribute("data-nav-layer")');
    expect(SHELL).toContain('data-nav-layer="more"');
    expect(SHELL).toContain('data-nav-layer="palette"');
    expect(SHELL).toContain("const item = paletteItems[activeIndex];");
    expect(SHELL).toContain("router.push(item.href);");
  });
});

describe("production QA: group/parent search, focus reconcile, group key coverage", () => {
  it("palette haystack uses real SUBPAGES parents and ignores the primary group", () => {
    expect(NAV).toContain("Object.entries(SUBPAGES)");
    expect(NAV).toContain('group.labelKey !== "nav.group.primary"');
    expect(NAV).toContain("parentLabel");
    expect(SHELL).not.toContain("item.href.startsWith(candidate.href + \"/\")");
  });
  it("More reconciles focus to its trigger on close at every width", () => {
    expect(SHELL).toContain("onCloseAutoFocus={(event) => {");
    expect(SHELL).toContain("moreTriggerRef.current?.focus();");
  });
  it("every More group label is a confirmed bilingual key", () => {
    const dict = read("src", "lib", "i18n", "dict.ts");
    const keys = [...MORE_GROUPS.admin, ...MORE_GROUPS.personal].map((g) => g.labelKey);
    for (const k of keys) {
      expect(dict.split('"' + k + '":').length - 1, k).toBe(2);
    }
    expect(keys).toContain("nav.group.account");
  });
});
