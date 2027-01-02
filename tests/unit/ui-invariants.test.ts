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

  it("uses the sans headline scale", () => {
    expect(section).toContain("text-xl font-semibold");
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

  it("uses a compact worktop bar: 48px mobile, 56px desktop", () => {
    expect(shell).toContain("mx-auto flex h-12 w-full max-w-[1200px] items-center gap-2 px-3 md:h-14");
    expect(shell).toContain("md:h-14");
    expect(shell).not.toContain("w-[232px]");
  });

  it("mobile uses a labelled bottom tab bar that immersive routes drop", () => {
    expect(shell).toContain("fixed inset-x-0 bottom-0");
    expect(shell).toContain("md:hidden");
    expect(shell).toContain("const immersive = EDGE_TO_EDGE_ROUTES.has(pathname);");
    expect(shell).toContain("{!immersive && (");
  });

  it("main content padding scales with viewport", () => {
    expect(shell).toMatch(/p-4[\s\S]{0,120}?sm:p-6[\s\S]{0,120}?lg:p-7/);
  });
});
