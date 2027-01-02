/**
 * Structural UI invariants for the Night Relay console shell and public pages.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { DICTS } from "@/lib/i18n/dict";

const SRC = join(__dirname, "..", "..", "src");
const read = (relative: string) => readFileSync(join(SRC, relative), "utf-8");

describe("login page invariants", () => {
  const login = read("app/(auth)/login/page.tsx");
  const form = read("app/(auth)/login/LoginForm.tsx");

  it("uses fixed inset-0 to lock the viewport", () => {
    expect(login).toContain("fixed inset-0");
  });

  it("wraps content in flex column with shrink-0 header", () => {
    expect(login).toContain("flex flex-col");
    expect(login).toContain("shrink-0");
  });

  it("main content fills remaining space (flex-1)", () => {
    expect(login).toContain("flex-1");
  });

  it("constrains the form column via max-w-* utility", () => {
    expect(login).toMatch(/max-w-(sm|md)/);
  });

  it("renders a single centered access panel", () => {
    expect(login).toContain("max-w-sm");
    expect(login).toContain("rounded-md border border-border bg-card p-5 sm:p-6");
  });

  it("keeps one heading and drops marketing subtitles and footnotes", () => {
    expect(login.match(/<h1\b/g) ?? []).toHaveLength(1);
    expect(login).toContain('t("login.signIn")');
    expect(login).not.toContain("brand.description");
    expect(login).not.toContain("login.footnote");
  });

  it("shows only the required credentials and accessible failure feedback", () => {
    expect(form).toContain('name="username"');
    expect(form).toContain('name="password"');
    expect(form).toContain('type="password"');
    expect(form.match(/required/g) ?? []).toHaveLength(2);
    expect(form).toContain('role="alert"');
    expect(form).toContain("apiErrorMessage");
    expect(form).toContain("authApi.login");
    expect(form).toContain('t("login.networkError")');
  });

  it("fits 320 and 390px with full-width fields and no horizontal minimum", () => {
    expect(login).toContain("px-4");
    expect(login).toContain("w-full max-w-sm");
    expect(login).not.toContain("min-w-[");
    expect(form).not.toContain("min-w-[");
  });

  it("defines the login copy and errors in both locales", () => {
    for (const locale of ["zh-CN", "en"] as const) {
      for (const key of [
        "login.signIn",
        "login.username",
        "login.password",
        "login.submit",
        "login.failed",
        "login.networkError",
      ]) {
        expect(DICTS[locale][key], `${locale} is missing ${key}`).toBeTruthy();
      }
    }
  });
});

describe("landing page invariants", () => {
  const landing = read("app/page.tsx");
  const terminal = read("app/ProtocolTerminal.tsx");

  it("opens with an interactive protocol terminal and real endpoints", () => {
    expect(landing).toContain("<ProtocolTerminal");
    expect(terminal).toContain("POST /v1/chat/completions");
    expect(terminal).toContain("POST /anthropic/v1/messages");
    expect(terminal).toContain("/v1beta/models/{model}:generateContent");
    expect(terminal).toContain("x-goog-api-key");
  });

  it("is an informative protocol entry: real guidance, no invented facts", () => {
    expect(landing).not.toContain("PROTOCOL_ROWS");
    expect(landing).not.toContain("brand.description");
    expect(landing).not.toContain("landing.fact.");
    expect(landing).not.toContain("landing.cta.title");
    expect(landing).not.toContain("landing.matrix.title");
    expect(landing).not.toContain("landing.control.title");
    expect(landing).not.toContain("landing.assistant.title");
    // One headline; real guidance (subtitle, flow, roles) and the live terminal.
    expect((landing.match(/<h1/g) ?? []).length).toBe(1);
    expect(landing).toContain("<ProtocolTerminal");
    expect(landing).toContain('t("welcome.subtitle")');
    expect(landing).toContain('t("welcome.how.title")');
    expect(landing).toContain('t("welcome.users.title")');
    expect(landing).toContain('t("welcome.admins.title")');
  });

  it("uses real link buttons and a visible keyboard focus ring", () => {
    expect(landing).toContain("buttonVariants");
    expect(landing).toContain("focus-visible:ring-ring");
    expect(landing).not.toMatch(/<Link[^>]*>\s*<Button/);
  });

  it("stacks hero buttons on mobile and lays them out on sm+", () => {
    expect(landing).toMatch(/flex flex-col gap-3 sm:flex-row/);
  });

  it("uses the sans display scale for the opening", () => {
    expect(landing).toContain("text-3xl font-semibold leading-[1.1] tracking-[-0.02em] [text-wrap:balance] sm:text-4xl");
  });

  it("pairs the message with the terminal on the 1200 work surface; terminal is one panel", () => {
    expect(landing).toContain("max-w-[1200px]");
    expect(landing).toContain("lg:grid-cols-12");
    expect(landing).toContain("lg:col-span-5");
    expect(landing).toContain("lg:col-span-7");
    expect(terminal).toContain("rounded-lg border border-border bg-card shadow-paper");
    expect(terminal).toContain("bg-primary/10");
    expect(terminal).toContain('t("welcome.terminalHint")');
  });

  it("how-it-works lists four steps and each role three capabilities, in both locales", () => {
    expect(landing).toContain("welcome.how.step");
    for (const locale of ["zh-CN", "en"] as const) {
      const d = DICTS[locale];
      expect(d["welcome.subtitle"], locale + " subtitle").toBeTruthy();
      for (let i = 1; i <= 4; i++) {
        expect(d["welcome.how.step" + i + ".title"], locale + " step" + i + " title").toBeTruthy();
        expect(d["welcome.how.step" + i + ".body"], locale + " step" + i + " body").toBeTruthy();
      }
      for (let i = 1; i <= 3; i++) {
        expect(d["welcome.users.line" + i], locale + " users line" + i).toBeTruthy();
        expect(d["welcome.admins.line" + i], locale + " admins line" + i).toBeTruthy();
      }
    }
  });

  it("defines the terminal hint in both locales", () => {
    for (const locale of ["zh-CN", "en"] as const) {
      expect(DICTS[locale]["welcome.terminalHint"], `${locale} is missing welcome.terminalHint`).toBeTruthy();
    }
  });

  it("terminal tabs and copy meet the 44px mobile touch target with a focus ring", () => {
    expect(terminal).toContain("h-11 shrink-0 cursor-pointer rounded px-2.5 font-mono text-xs");
    expect(terminal).toContain("focus-visible:ring-inset");
    expect(terminal).toContain("inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5");
    expect(terminal).toContain("flex items-center justify-between gap-2 border-b border-border bg-muted/50 px-3 py-2");
  });

  it("header nav is icon-only, labelled, and ordered like the hero (way in before docs)", () => {
    expect(landing).toContain('aria-label={user ? t("welcome.enterConsole") : t("welcome.signIn")}');
    expect(landing).toContain('aria-label={t("welcome.readDocs")}');
    expect(landing).toContain("<LogIn");
    const navStart = landing.indexOf("<nav");
    const wayIn = landing.indexOf('href={user ? consoleHref : "/login"}', navStart);
    const docs = landing.indexOf('href="/docs"', navStart);
    expect(wayIn).toBeGreaterThan(-1);
    expect(docs).toBeGreaterThan(wayIn);
  });
});

describe("dashboard invariants", () => {
  const keysPage = read("app/(user)/dashboard/keys/page.tsx");
  const usagePage = read("app/(user)/dashboard/usage/page.tsx");

  it("has no lifetime stat tiles above the key list", () => {
    expect(keysPage).not.toContain("StatCard");
    expect(keysPage).not.toContain("dashboard.stat.tokensUsed");
  });

  it("hides low-priority table columns on small screens", () => {
    expect(keysPage).toMatch(/hidden\s+[^"]*(md|lg|xl):table-cell/);
  });

  it("table is wrapped in overflow-x-auto for narrow viewports", () => {
    expect(keysPage).toContain("overflow-x-auto");
  });

  it("renders keys and usage as console sections instead of card stacks", () => {
    expect(keysPage).toContain("dashboard-keys-heading");
    expect(usagePage).toContain("dashboard-usage-heading");
    expect(keysPage).not.toContain("<Card");
    expect(usagePage).not.toContain("<Card");
  });
});

describe("SectionPageLayout invariants", () => {
  const section = read("components/shared/PageHeader.tsx");

  it("title and actions share one wrapping row, no filler subtitle", () => {
    expect(section).toContain("flex flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2");
    expect(section).not.toContain("sm:flex-row");
  });

  it("keeps the title in the accessibility tree while actions and breadcrumb remain visible", () => {
    expect((section.match(/<h2\b/g) ?? []).length).toBe(1);
    expect(section).toContain('<h2 className="sr-only">');
    expect(section).toContain("{title}");
    expect(section).not.toContain("text-xl font-semibold");
    expect(section).toContain("data-page-header");
    expect(section).toContain('className="mb-2 text-sm text-muted-foreground"');
    expect(section).toContain('className="flex shrink-0 flex-wrap items-center gap-2"');
  });
});

describe("docs page invariants", () => {
  const docs = read("app/(user)/dashboard/docs/DocsContent.tsx");
  const app = read("components/docs/UserDocsApp.tsx");

  it("code cards stack on mobile", () => {
    expect(docs).toMatch(/grid-cols-1[\s\S]+?lg:grid-cols-2/);
  });

  it("table overflow-x-auto wraps long URL rows", () => {
    expect(docs).toContain("overflow-x-auto");
  });

  it("puts the chapter outline in the left column on desktop", () => {
    expect(app).toContain("lg:grid-cols-[14.5rem_minmax(0,1fr)]");
    // The outline is a sticky left column under the 56px worktop bar.
    expect(app).toContain("lg:sticky lg:top-14");
  });
});

describe("app shell invariants", () => {
  const shell = read("components/layouts/AuthenticatedLayout.tsx");
  const header = shell.slice(shell.indexOf("<header"), shell.indexOf("</header>"));
  const sidebarChrome = shell.slice(shell.indexOf("const sidebarLink"), shell.indexOf("const sidebarFooter"));

  it("desktop uses a persistent sticky sidebar with an icon rail and full-width collapse state", () => {
    expect(shell).toContain("<aside");
    expect(shell).toContain("sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-sidebar md:flex");
    expect(shell).toContain('collapsed ? "w-16" : "w-16 lg:w-[232px]"');
    expect(shell).toContain("COLLAPSE_KEY");
    expect(shell).toContain("hidden h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:inline-flex");
    expect(shell).toContain('<PanelLeftClose className="h-5 w-5" aria-hidden />');
    expect(shell).toContain('<PanelLeft className="h-5 w-5" aria-hidden />');
    expect(shell).toContain('aria-label={collapsed ? t("nav.sidebar.expand") : t("nav.sidebar.collapse")}');
  });

  it("sidebar groups navigation and highlights the active item", () => {
    expect(sidebarChrome).toContain("sidebarSections.map((section) => (");
    expect(sidebarChrome).toContain("section.items.map(sidebarLink)");
    expect(sidebarChrome).toContain('aria-current={active ? "page" : undefined}');
    expect(sidebarChrome).toContain("bg-sidebar-accent font-medium text-sidebar-foreground");
  });

  it("top bar is a slim tools-only strip with no announcements, More trigger, or page navigation", () => {
    expect(header.length).toBeGreaterThan(0);
    expect(header).toContain("mx-auto flex h-12 w-full max-w-[1200px] items-center gap-2 px-3 md:h-14 md:px-5");
    expect(header).toContain("inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:hidden");
    expect(header).toContain('<div className="min-w-0 lg:hidden">{brand}</div>');
    expect(header).toContain("onClick={(e) => { drawerTriggerRef.current = e.currentTarget; setCommandOpen(false); setMoreOpen(false); setDrawerOpen(true); }}");
    expect((header.match(/aria-label=\{t\("nav\.more"\)\}/g) ?? []).length).toBe(1);
    expect(header).toContain("onClick={openPalette}");
    expect(header).toContain('aria-label={t("nav.quickJump")}');
    expect(header).toContain("⌘K");
    expect((header.match(/<UserMenu/g) ?? []).length).toBe(1);
    expect((header.match(/<button/g) ?? []).length).toBe(2);
    expect(header).not.toContain("announcements");
    expect(header).not.toContain("openMore(");
    expect(header).not.toContain("hidden lg:inline-flex");
    expect(header).not.toContain("sidebarSections.map");
    expect(header).not.toContain("primary.map");
    expect(header).not.toContain("sidebarLink");
    expect(shell).toContain("<AnnouncementBanner announcements={announcements} />");
  });

  it("mobile bottom bar, More modal, drawer, exclusivity, and immersive behavior stay wired", () => {
    expect(shell).toContain('className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden"');
    expect(shell).toContain("primary.map((item) => {");
    expect(shell).toContain("{mobileLabel(item)}");
    expect((shell.match(/min-h-14/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect((shell.match(/setDrawerOpen\(true\)/g) ?? []).length).toBe(1);
    expect(shell).toContain("onClick={(e) => openMore(e.currentTarget)}");
    expect(shell).toContain("<Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>");
    expect(shell).toContain('side="left"');
    expect(shell).toContain("w-[280px] flex-col bg-sidebar p-0");
    expect(shell).toContain("drawerTriggerRef.current?.focus()");
    expect(shell).toContain("<Modal open={moreOpen}");
    expect(shell).toContain('data-nav-layer="more"');
    expect(shell).toContain("moreTriggerRef.current?.focus()");
    expect(shell).toMatch(/const openMore[\s\S]{0,180}setDrawerOpen\(false\)[\s\S]{0,120}setMoreOpen\(true\)/);
    expect(shell).toMatch(/const openPalette[\s\S]{0,180}setMoreOpen\(false\)[\s\S]{0,120}setDrawerOpen\(false\)/);
    expect(shell).toContain("onClick={(e) => { drawerTriggerRef.current = e.currentTarget; setCommandOpen(false); setMoreOpen(false); setDrawerOpen(true); }}");
    expect(shell).toContain("const immersive = EDGE_TO_EDGE_ROUTES.has(pathname);");
    expect(shell).toMatch(/\{!immersive && \(\s*<nav[\s\S]{0,240}grid-cols-5[\s\S]{0,240}md:hidden/);
    expect(shell).toContain("inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:hidden");
  });

  it("main content padding scales with viewport and keeps mobile safe-area clearance", () => {
    expect(shell).toContain("flex-1 p-4 pb-[calc(4rem+env(safe-area-inset-bottom))] sm:p-6 sm:pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-6 lg:p-7");
  });
});
