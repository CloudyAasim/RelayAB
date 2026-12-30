/**
 * Structural UI invariants for the Signal Ledger shell and public pages.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const SRC = join(__dirname, "..", "..", "src");
const read = (relative: string) => readFileSync(join(SRC, relative), "utf-8");

describe("login page invariants", () => {
  const login = read("app/(auth)/login/page.tsx");

  it("uses fixed inset-0 to lock viewport", () => {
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

  it("uses the editorial split layout on desktop", () => {
    expect(login).toContain("lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]");
    expect(login).toContain("hidden min-w-0 lg:block");
  });
});

describe("landing page invariants", () => {
  const landing = read("app/page.tsx");

  it("uses an editorial endpoint specimen and protocol row", () => {
    expect(landing).toContain("POST /v1/chat/completions");
    expect(landing).toContain("OpenAI · Anthropic · Gemini");
    expect(landing).toContain("quickstart");
  });

  it("uses a responsive steps grid", () => {
    expect(landing).toMatch(/grid gap-8 sm:grid-cols-2 sm:gap-x-10 sm:gap-y-8/);
  });

  it("stacks buttons on mobile and lays them out on sm+", () => {
    expect(landing).toMatch(/flex flex-col gap-3 sm:flex-row/);
  });

  it("uses serif display typography for the opening", () => {
    expect(landing).toContain("font-serif text-5xl font-medium leading-[0.98]");
  });
});

describe("dashboard invariants", () => {
  const dashboard = read("app/(user)/dashboard/page.tsx");

  it("has no lifetime stat tiles above the key list", () => {
    expect(dashboard).not.toContain("StatCard");
    expect(dashboard).not.toContain("dashboard.stat.tokensUsed");
  });

  it("hides low-priority table columns on small screens", () => {
    expect(dashboard).toMatch(/hidden\s+[^"]*(md|lg|xl):table-cell/);
  });

  it("table is wrapped in overflow-x-auto for narrow viewports", () => {
    expect(dashboard).toContain("overflow-x-auto");
  });

  it("renders keys and usage as ledger sections instead of card stacks", () => {
    expect(dashboard).toContain("dashboard-keys-heading");
    expect(dashboard).toContain("dashboard-usage-heading");
    expect(dashboard).not.toContain("<Card");
  });
});

describe("SectionPageLayout invariants", () => {
  const section = read("components/layouts/SectionPageLayout.tsx");

  it("title/actions row stacks on mobile", () => {
    expect(section).toMatch(/flex-col[\s\S]+?sm:flex-row/);
  });

  it("uses the serif headline scale", () => {
    expect(section).toContain("font-serif text-3xl");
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
    expect(app).toContain("lg:grid-cols-[15.5rem_minmax(0,1fr)]");
    expect(app).toContain("lg:order-first");
  });
});

describe("app shell invariants", () => {
  const shell = read("components/layouts/AuthenticatedLayout.tsx");

  it("uses the 56px top bar and 64px icon rail", () => {
    expect(shell).toContain('h-14 shrink-0 items-center');
    expect(shell).toContain('"w-16"');
  });

  it("mobile drawer uses fixed positioning and an overlay", () => {
    expect(shell).toContain("fixed inset-0 z-50 lg:hidden");
    expect(shell).toContain("bg-foreground/40");
  });

  it("main content padding scales with viewport", () => {
    expect(shell).toMatch(/p-4[\s\S]{0,120}?sm:p-6[\s\S]{0,120}?lg:p-8/);
  });
});
