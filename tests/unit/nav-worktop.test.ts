/**
 * tests/unit/nav-worktop.test.ts
 *
 * The console shell: a sticky left sidebar (64px icon rail, 232px expanded)
 * on desktop, a slim utility top bar, and a mobile drawer plus five-column
 * bottom tab bar. Spaces stay isolated; immersive routes drop bottom tabs;
 * More and the command palette still expose every destination.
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

describe("the shell wires the sidebar worktop", () => {
  it("renders a sticky desktop sidebar: 64px rail, 232px expanded, persisted collapse", () => {
    expect(SHELL).toContain("sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-sidebar md:flex");
    expect(SHELL).toContain('collapsed ? "w-16" : "w-16 lg:w-[232px]"');
    expect(SHELL).toContain('const COLLAPSE_KEY = "relayab-sidebar-collapsed";');
    expect(SHELL).toContain("localStorage.getItem(COLLAPSE_KEY)");
    expect(SHELL).toContain('localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0")');
  });

  it("collapsed rail keeps Y height and icon X/size fixed (opacity labels, never justify-center/px-0/hidden)", () => {
    expect(SHELL).toContain('title={t(item.labelKey)}');
    expect(SHELL).toContain("flex items-center justify-start gap-2.5 overflow-hidden rounded-md px-2.5 py-2 text-sm");
    expect(SHELL).toContain('collapsed ? "md:opacity-0" : "md:opacity-100"');
    expect(SHELL).not.toContain("md:justify-center");
    expect(SHELL).not.toContain("md:px-0");
    expect(SHELL).not.toContain('mb-1 px-2.5 text-xs font-medium text-muted-foreground", collapsed ? "md:hidden');
  });

  it("sidebar carries brand, admin workspace switch, grouped navigation and one collapse button", () => {
    expect(SHELL).toContain("const sidebarSections = sectionsForSpace(space);");
    expect(SHELL).toContain("sidebarSections.map((section) => (");
    expect(SHELL).toContain("{sidebarNav}");
    expect(SHELL).toContain("{sidebarFooter}");
    expect(SHELL).toContain("collapsedWorkspaceButton");
    expect(SHELL).toContain('href={nextSpaceHref}');
    expect(SHELL).toContain('space === "admin" ? "/dashboard" : "/admin"');
    const footerStart = SHELL.indexOf("const sidebarFooter = (");
    const shellReturn = SHELL.indexOf("return (", footerStart);
    const footer = SHELL.slice(footerStart, shellReturn);
    expect(footer).toContain("onClick={toggleCollapsed}");
    expect(footer).toContain("nav.sidebar.expand");
    expect(footer).toContain("nav.sidebar.collapse");
    expect((footer.match(/<button/g) ?? []).length).toBe(1);
    expect(footer).not.toContain("UserMenu");
  });

  it("places the removed page heading in the top bar left, synced from the sr-only page heading", () => {
    expect(SHELL).toContain('querySelector("h1.sr-only, h2.sr-only")');
    expect(SHELL).toContain("{pageTitle}");
  });

  it("slim topbar carries only hamburger, mobile brand, palette and one UserMenu", () => {
    const headerStart = SHELL.indexOf("<header");
    const headerEnd = SHELL.indexOf("</header>", headerStart);
    const header = SHELL.slice(headerStart, headerEnd);
    expect(header).toContain("mx-auto flex h-12 w-full max-w-[1200px] items-center gap-2 px-3 md:h-14 md:px-5");
    expect(header).toContain("inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:hidden");
    expect(header).toContain('<div className="min-w-0 lg:hidden">{brand}</div>');
    expect(header).toContain("onClick={openPalette}");
    expect(header).toContain('aria-label={t("nav.quickJump")}');
    expect(header).toContain('className="hidden font-mono text-xs text-muted-foreground xl:inline">\u2318K');
    expect((header.match(/<UserMenu/g) ?? []).length).toBe(1);
    expect(header).not.toContain("Megaphone");
    expect(header).not.toContain("openMore");
    expect(header).not.toContain("hidden lg:inline-flex");
    expect(header).not.toContain("primary.map");
    expect(header).not.toContain("sidebarNav");
    expect(header).not.toContain("ADMIN_NAV");
    expect(header).not.toContain("USER_NAV");
  });

  it("mobile bottom tab bar pins four labelled primaries plus More on a safe-area 5-column grid", () => {
    expect(SHELL).toContain("fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden");
    expect(SHELL).toContain("{primary.map((item) => {");
    expect(SHELL).toContain("const mobileLabel = (item: NavItem) =>");
    expect(SHELL).toContain('t("nav.mobile.home")');
    expect(SHELL).toContain('t("nav.mobile.assistant")');
    expect(SHELL).toContain("flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-xs");
    expect(SHELL).toContain('<span className="max-w-full truncate">{t("nav.more")}</span>');
    expect(SHELL).not.toContain("text-[11px]");
  });

  it("immersive routes hide bottom tabs but keep the 44px hamburger drawer", () => {
    expect(SHELL).toContain("const immersive = EDGE_TO_EDGE_ROUTES.has(pathname);");
    expect(SHELL).toContain("{!immersive && (");
    const headerStart = SHELL.indexOf("<header");
    const headerEnd = SHELL.indexOf("</header>", headerStart);
    const header = SHELL.slice(headerStart, headerEnd);
    expect(header).toContain("Menu");
    expect(header).toContain('aria-label={t("nav.more")}');
    expect(header).toContain("lg:hidden");
    expect(header).toContain("setDrawerOpen(true)");
    expect(SHELL).not.toContain('immersive ? "inline-flex"');
    expect(SHELL).toContain("onClick={(e) => openMore(e.currentTarget)}");
  });

  it("hamburger opens the left Sheet drawer; bottom More opens the focus-managed Modal", () => {
    expect(SHELL).toContain("const drawerTriggerRef = useRef<HTMLButtonElement | null>(null);");
    expect(SHELL).toContain("drawerTriggerRef.current = e.currentTarget; setCommandOpen(false); setMoreOpen(false); setDrawerOpen(true);");
    expect(SHELL).toContain("onClick={(e) => openMore(e.currentTarget)}");
    expect(SHELL).toContain("moreTriggerRef.current = trigger;");
    expect(SHELL).toContain("<Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>");
    expect(SHELL).toContain('<SheetContent side="left" className="flex w-[280px] flex-col bg-sidebar p-0"');
    expect(SHELL).toContain("onCloseAutoFocus={(event) => { event.preventDefault(); drawerTriggerRef.current?.focus(); }}");
    const sheetStart = SHELL.indexOf("<Sheet open={drawerOpen}");
    const sheetEnd = SHELL.indexOf("</Sheet>", sheetStart);
    const sheet = SHELL.slice(sheetStart, sheetEnd);
    expect(sheet).toContain("{brand}");
    expect(sheet).toContain("{workspaceSwitch}");
    expect(sheet).toContain("{sidebarNav}");
    expect(SHELL).toContain("<Modal open={moreOpen} onOpenChange={(o) => (o ? setMoreOpen(true) : closeMore())}>");
    expect(SHELL).toContain("moreTriggerRef.current?.focus();");
  });

  it("More remains a compact functional directory of secondary groups", () => {
    expect(SHELL).toContain("max-h-[70dvh] space-y-3 overflow-y-auto");
    expect(SHELL).toContain('className="grid grid-cols-2 gap-1"');
    const secondary = MORE_GROUPS.admin.slice(1).flatMap((g) => g.hrefs);
    for (const primary of ["/admin", "/admin/usage", "/admin/accounts/users", "/admin/providers"]) {
      expect(secondary).not.toContain(primary);
    }
  });

  it("More Modal remains a focus-returning grouped directory with Escape support", () => {
    const modalStart = SHELL.indexOf("<Modal open={moreOpen}");
    const modalEnd = SHELL.indexOf("</Modal>", modalStart);
    const moreModal = SHELL.slice(modalStart, modalEnd);
    expect(moreModal).toContain("onOpenChange={(o) => (o ? setMoreOpen(true) : closeMore())}");
    expect(moreModal).toContain('data-nav-layer="more"');
    expect(moreModal).toContain('className="max-w-md"');
    expect(moreModal).toContain("MORE_GROUPS[space].map");
    expect(moreModal).toContain("onCloseAutoFocus={(event) => {");
    expect(moreModal).toContain("moreTriggerRef.current?.focus();");
    expect(SHELL).toContain('if (event.key === "Escape" && moreOpenRef.current && !commandOpenRef.current) {');
    expect(SHELL).toContain("closeMore();");
    expect(moreModal).toContain("nav.moreTitle");
  });

  it("sidebar navigation uses one active resolver with altHrefs for subroute highlighting", () => {
    const activeStart = SHELL.indexOf("const isActive = (item: NavItem) =>");
    const paletteStart = SHELL.indexOf("const paletteItems = useMemo(", activeStart);
    const active = SHELL.slice(activeStart, paletteStart);
    expect(active).toContain("isNavItemActive(pathname, item.href, { exact: item.exact })");
    expect(active).toContain("(item.altHrefs ?? []).some((href) => isNavItemActive(pathname, href))");
    expect(SHELL).toContain("const active = isActive(item);");
    expect(SHELL).toContain('aria-current={active ? "page" : undefined}');
    expect(SHELL).not.toContain("primary.findIndex(isActive)");
  });

  it("admin workspace switch lives in sidebar, drawer and More Modal; users never see it", () => {
    expect(SHELL).toContain('const canSwitch = role === "admin";');
    expect((SHELL.match(/\{workspaceSwitch\}/g) ?? []).length).toBe(3);
    expect(SHELL).toContain("collapsedWorkspaceButton");
    expect(SHELL).toContain('{canSwitch && <div className="px-3 pt-3">{workspaceSwitch}</div>}');
    expect(SHELL).toContain('{canSwitch && <div className="md:hidden">{workspaceSwitch}</div>}');
    expect(SHELL).toContain("nav.workspace.personal");
    expect(SHELL).toContain("nav.workspace.admin");
  });

  it("keeps 44px mobile controls, 40px topbar controls, 4px rhythm and 12px labels", () => {
    expect(SHELL).toContain("inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:hidden");
    expect(SHELL).toContain("flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-xs");
    expect(SHELL).toContain("inline-flex h-11 items-center rounded px-2.5 text-xs font-medium transition-colors md:h-8");
    expect(SHELL).toContain("inline-flex h-10 items-center gap-1.5 rounded-md px-2.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground");
    expect(SHELL).toContain('h-10 w-full items-center justify-start gap-2.5 overflow-hidden rounded-md border border-border bg-card px-2.5 text-sm text-muted-foreground');
    expect(SHELL).toContain('collapsed ? <PanelLeft className="h-5 w-5" aria-hidden /> : <PanelLeftClose className="h-5 w-5" aria-hidden />');
    expect(SHELL).toContain('className="space-y-1"');
    expect(SHELL).not.toContain("space-y-0.5");
    expect(SHELL).not.toContain("text-[11px]");
  });

  it("palette keeps space isolation, group search, arrows, Enter, IME guard and auto-scroll", () => {
    expect(SHELL).toContain("searchPaletteItems(paletteNavItems(space, t), query)");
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
    expect(SHELL).toContain("autoFocus");
    expect(SHELL).toContain('role="listbox"');
    expect(SHELL).toContain("if (paletteItems.length === 0) return;");
    expect(SHELL).not.toMatch(/setCommandOpen\(\(open\) => \{[\s\S]{0,80}?setMoreOpen/);
  });

  it("one layer at a time: More, drawer and palette close each other", () => {
    expect(SHELL).toContain("setCommandOpen(false);\n    setDrawerOpen(false);\n    setMoreOpen(true);");
    expect(SHELL).toContain("setMoreOpen(false);\n    setDrawerOpen(false);\n    setCommandOpen(true);");
    expect(SHELL).toContain("setCommandOpen(false); setMoreOpen(false); setDrawerOpen(true);");
    expect(SHELL).toContain("setMoreOpen(false);\n    setCommandOpen(false);\n    setDrawerOpen(false);");
  });

  it("keeps quick jump, account and content-column announcements without a topbar indicator", () => {
    expect(SHELL).toContain("xl:inline\">\u2318K");
    expect(SHELL).toContain("<UserMenu");
    expect(SHELL).not.toContain("Megaphone");
    expect(SHELL).toContain("<AnnouncementBanner announcements={announcements} />");
  });

  it("page header keeps the title screen-reader-only with action and breadcrumb slots visible", () => {
    expect(HEADER).toContain('<h2 className="sr-only">');
    expect(HEADER).not.toContain("text-xl font-semibold leading-[1.2]");
    expect(HEADER).toContain("{actions != null && (");
    expect(HEADER).toContain("{breadcrumb &&");
    expect(HEADER).toContain("description,");
  });

  it("nav copy exists in both locales", () => {
    for (const key of ["nav.workspace.label", "nav.workspace.personal", "nav.workspace.admin", "nav.primary", "nav.more", "nav.moreTitle", "nav.sidebar.collapse", "nav.sidebar.expand"]) {
      expect(DICTS["zh-CN"][key], key).toBeTruthy();
      expect(DICTS.en[key], key).toBeTruthy();
    }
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
