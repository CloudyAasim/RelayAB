/**
 * Structural UI invariants for the Night Relay console shell and public pages.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const SRC = join(__dirname, "..", "..", "src");
const read = (relative: string) => readFileSync(join(SRC, relative), "utf-8");

describe("login page invariants", () => {
  const login = read("app/(auth)/login/page.tsx");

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

  it("uses a responsive four-fact strip and four-step flow", () => {
    expect(landing).toContain("sm:grid-cols-2 lg:grid-cols-4");
    expect(landing).toContain("sm:grid-cols-2");
    expect(landing).toContain("grid gap-px overflow-hidden rounded-md border");
  });

  it("stacks hero buttons on mobile and lays them out on sm+", () => {
    expect(landing).toMatch(/flex flex-col gap-3 sm:flex-row/);
  });

  it("uses the sans display scale for the opening", () => {
    expect(landing).toContain("text-3xl font-semibold leading-[1.1] tracking-[-0.02em] [text-wrap:balance] sm:text-4xl");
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

  it("renders keys and usage as console sections instead of card stacks", () => {
    expect(dashboard).toContain("dashboard-keys-heading");
    expect(dashboard).toContain("dashboard-usage-heading");
    expect(dashboard).not.toContain("<Card");
  });
});

describe("SectionPageLayout invariants", () => {
  const section = read("components/shared/PageHeader.tsx");

  it("title/actions row stacks on mobile", () => {
    expect(section).toMatch(/flex-col[\s\S]+?sm:flex-row/);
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
    expect(app).toContain("lg:grid-cols-[15.5rem_minmax(0,1fr)]");
    expect(app).toContain("lg:order-first");
  });
});

describe("app shell invariants", () => {
  const shell = read("components/layouts/AuthenticatedLayout.tsx");

  it("uses the full-height 232px console sidebar and 48px top bar", () => {
    expect(shell).toContain("sticky top-0 hidden h-screen w-[232px]");
    expect(shell).toContain("h-12 shrink-0 items-center");
  });

  it("mobile drawer uses fixed positioning and an overlay", () => {
    expect(shell).toContain("fixed inset-0 z-50 lg:hidden");
    expect(shell).toContain("bg-black/70");
  });

  it("main content padding scales with viewport", () => {
    expect(shell).toMatch(/p-4[\s\S]{0,120}?sm:p-6[\s\S]{0,120}?lg:p-7/);
  });
});
