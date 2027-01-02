/**
 * tests/unit/public-entry-settings.test.ts
 *
 * Phase-2 personal/public refactor: the public entry is a lean protocol door
 * (brand / one headline / way in / docs / live terminal), the plans page scans
 * applicable plans with real usage and actions intact, and settings is a single
 * layer of task forms with honest save feedback.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DICTS } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");
const landing = read("src", "app", "page.tsx");
const rootLayout = read("src", "app", "layout.tsx");
const plans = read("src", "app", "(user)", "dashboard", "plans", "page.tsx");
const planCard = read("src", "app", "(user)", "dashboard", "plans", "PlanCard.tsx");
const settings = read("src", "app", "(user)", "dashboard", "settings", "page.tsx");
const nameForm = read("src", "app", "(user)", "dashboard", "settings", "DisplayNameForm.tsx");
const timezoneForm = read("src", "app", "(user)", "dashboard", "settings", "TimezoneForm.tsx");
const passwordForm = read("src", "app", "(user)", "dashboard", "settings", "ChangePasswordForm.tsx");

describe("public entry is a lean protocol door", () => {
  it("keeps brand, one headline, way in, docs and the live terminal", () => {
    expect((landing.match(/<h1/g) ?? []).length).toBe(1);
    expect(landing).toContain('t("welcome.title")');
    expect(landing).toContain("<ProtocolTerminal");
    expect(landing).toContain('href="/docs"');
    expect(landing).toContain('href="/login"');
    expect(landing).toContain("welcome.enterConsole");
    expect(landing).toContain("<ThemeToggle");
  });

  it("drops invented facts and marketing bands, keeps real guidance", () => {
    for (const gone of [
      "PROTOCOL_ROWS",
      "brand.description",
      "landing.fact.",
      "landing.cta.title",
      "landing.matrix.title",
      "landing.control.title",
    ]) {
      expect(landing, gone).not.toContain(gone);
    }
    expect(landing).toContain('t("welcome.subtitle")');
    expect(landing).toContain('t("welcome.how.title")');
    expect(landing).toContain('t("welcome.users.title")');
    expect(landing).toContain('t("welcome.admins.title")');
  });

  it("renders valid link buttons with visible keyboard focus", () => {
    expect(landing).toContain("buttonVariants");
    expect(landing).toContain("focus-visible:ring-ring");
    expect(landing).not.toMatch(/<Link[^>]*>\s*<Button/);
  });

  it("is responsive on the centred work surface, buttons stack on phones", () => {
    expect(landing).toContain("max-w-[1200px]");
    expect(landing).toMatch(/flex flex-col gap-3 sm:flex-row/);
    expect(landing).toContain("px-4");
  });

  it("shares the body's free space with the global footer instead of adding a viewport", () => {
    expect(landing).toContain(
      '<div className="flex flex-1 flex-col bg-background text-foreground">',
    );
    expect(landing).not.toMatch(/\bmin-h-screen\b|\bh-screen\b|\boverflow-hidden\b/);
    expect(rootLayout).toContain('<body className="flex min-h-screen flex-col antialiased">');
    expect(rootLayout).toContain('<div className="flex flex-1 flex-col">{children}</div>');
    expect(rootLayout).toContain("<Footer");
  });
});

describe("plans scan applicable plans with real usage and actions", () => {
  it("states the applicable count up front", () => {
    expect(plans).toContain("dashboard.plans.applicable");
    expect(plans).toContain("{visible.length > 0 && (");
  });

  it("keeps quota, usage, keys and endpoints on the card", () => {
    expect(planCard).toContain("QuotaPanel");
    expect(planCard).toContain("overflow-x-auto");
    expect(planCard).toContain("endpoints.map");
    expect(plans).toContain("<UsageReportView");
    expect(plans).toContain("hideCredits");
    expect(planCard).toContain("<CreateKeyButton");
  });

  it("shows real usage and the create action before a card is expanded", () => {
    const start = planCard.indexOf("<Card padded={false}>");
    const collapsedHeader = planCard.slice(start, planCard.indexOf("{open && (", start));
    expect(collapsedHeader).toContain("usageSummary");
    expect(collapsedHeader).toContain("<CreateKeyButton");
    expect(collapsedHeader).toContain('aria-expanded={open}');
    expect(collapsedHeader).toContain("min-w-0 break-words");
    expect(plans).toContain("usageSummary={");
    expect(plans).toContain("formatNumber(report.summary.totalTokens, locale)");
    expect(plans).toContain("range: rangeLabel");
  });
});

describe("settings: single layer of tasks, honest feedback", () => {
  it("stacks the three task forms in one column, no nested cards", () => {
    expect(settings).toContain('className="space-y-4"');
    expect((settings.match(/<CollapsibleCard/g) ?? []).length).toBe(3);
    expect(settings).not.toContain("<Card");
    expect((settings.match(/keepMounted/g) ?? []).length).toBe(3);
  });

  it("save feedback is real: success only after the API resolves, error on failure", () => {
    const forms = [
      { source: nameForm, call: "await meApi.profile({ displayName: trimmed });" },
      { source: timezoneForm, call: "await meApi.profile({ timezone });" },
      {
        source: passwordForm,
        call: "await authApi.changePassword({ currentPassword, newPassword, confirmPassword });",
      },
    ];

    for (const { source, call } of forms) {
      expect(source).toContain(call);
      const callAt = source.indexOf(call);
      const successAt = source.indexOf("setSuccess(true)");
      expect(successAt).toBeGreaterThan(callAt);
      expect(source).toContain("setError(apiErrorMessage(t, err.code, err.message))");
      expect(source).toContain("{error && (");
      expect(source).not.toContain("console.");
    }
    expect(nameForm).toContain('role="alert"');
    expect(passwordForm).toContain("setCurrentPassword(\"\")");
  });

  it("has every page-level label in both locales", () => {
    const keys = [
      "welcome.title",
      "welcome.signIn",
      "welcome.enterConsole",
      "welcome.readDocs",
      "dashboard.plans.applicable",
      "dashboard.plans.title",
      "dashboard.plans.createKey",
      "dashboard.plans.quotaUnavailable",
      "usage.table.tokens",
      "usage.range.7d",
      "settings.title",
      "settings.profile.title",
      "settings.timezone.title",
      "settings.password.title",
      "settings.displayName.success",
      "settings.timezone.success",
      "settings.password.success",
    ];
    for (const locale of ["zh-CN", "en"] as const) {
      for (const key of keys) {
        expect(DICTS[locale][key], `${locale} is missing ${key}`).toBeTruthy();
      }
    }
  });
});
