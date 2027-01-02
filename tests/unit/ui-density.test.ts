/**
 * Signal Ledger density and geometry guards.
 *
 * The design moved from stacked cards to ledger tables and an editorial shell;
 * these checks keep the flat surfaces, table density, filter touch targets and
 * dashboard structure from drifting back.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

describe("ledger primitives", () => {
  it("Card is a flat hairline panel with responsive padding", () => {
    const card = read("src", "components", "ui", "Card.tsx");
    expect(card).toContain('padded && "p-4 sm:p-6"');
    expect(card).not.toContain("shadow-paper");
    expect(card).toContain("font-mono text-xl");
  });

  it("stat tiles are label + figure, no hint or trend props", () => {
    const card = read("src", "components", "ui", "Card.tsx");
    expect(card).not.toMatch(/\bhint\??:/);
    expect(card).not.toMatch(/\btrend\??:/);
    expect(card).toContain('className="flex items-center justify-between gap-2"');
  });

  it("tables are flat ledger rows with tabular numerals", () => {
    const table = read("src", "components", "ui", "Table.tsx");
    expect(table).toContain("tabular-nums");
    // No whole-row highlight: the row is not tinted on hover.
    expect(table).not.toContain("hover:bg-accent/70");
    expect(table).toContain("border-b border-border bg-muted/40");
    expect(table).not.toContain("shadow-paper");
  });

  it("badges are compact square-ish tags", () => {
    const badge = read("src", "components", "ui", "Badge.tsx");
    expect(badge).toContain("whitespace-nowrap rounded-sm px-1.5 py-0.5");
    expect(badge).not.toContain("rounded-full");
  });
});

describe("app shell", () => {
  const shell = read("src", "components", "layouts", "AuthenticatedLayout.tsx");

  it("uses an icon/full sidebar and a slim tools-only top bar", () => {
    expect(shell).toContain("<aside");
    expect(shell).toContain("sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-sidebar md:flex");
    expect(shell).toContain('collapsed ? "w-16" : "w-16 lg:w-[232px]"');
    expect(shell).toContain("mx-auto flex h-12 w-full max-w-[1200px] items-center gap-2 px-3 md:h-14 md:px-5");
    expect(shell).toContain("md:h-14");
    expect(shell).toContain("inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:hidden");
    expect((shell.match(/min-h-14/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(shell).toContain("bg-sidebar-accent font-medium text-sidebar-foreground");
    expect(shell).not.toContain("SidebarInset");
    expect(shell).not.toContain("text-[11px]");
  });

  it("keeps the quick jump palette keyboard accessible", () => {
    expect(shell).toContain("⌘K");
    expect(shell).toContain("autoFocus");
    expect(shell).toContain("nav.quickJump");
    expect(shell).toContain("onKeyDown={onPaletteKey}");
    expect(shell).toContain("aria-activedescendant={paletteItems[activeIndex]");
    expect(shell).toContain("focus-visible:ring-2 focus-visible:ring-ring");
  });
});
describe("dashboard ledger", () => {
  const keysPage = read("src", "app", "(user)", "dashboard", "keys", "page.tsx");
  const usagePage = read("src", "app", "(user)", "dashboard", "usage", "page.tsx");

  it("renders keys and usage as separate flat console sections", () => {
    expect(keysPage).toContain("dashboard-keys-heading");
    expect(usagePage).toContain("dashboard-usage-heading");
    expect(keysPage).not.toContain("<Card");
    expect(usagePage).not.toContain("<Card");
    expect(keysPage).toContain("border-y border-border");
    expect(usagePage).toContain("border-y border-border");
  });

  it("collapses the breakdown by default on both usage surfaces", () => {
    const admin = read("src", "app", "(admin)", "admin", "usage", "page.tsx");
    expect(usagePage).toContain('<UsageCollapsiblePanel title={t("usage.breakdown.title")} meta={rangeLabel}>');
    expect(admin).toContain('<UsageCollapsiblePanel title={t("usage.breakdown.title")} meta={rangeLabel}>');
  });

  it("shows the assistant row plus two keys, folding the rest", () => {
    expect(keysPage).toContain("<ExpandableTableRows");
    expect(keysPage).toContain("initial={2}");
    expect(keysPage).toContain('moreLabel={t("dashboard.apiKeys.showMore"');
  });

  it("keeps the page title and action on one row on phones", () => {
    const layout = read("src", "components", "layouts", "SectionPageLayout.tsx");
    const header = read("src", "components", "shared", "PageHeader.tsx");
    expect(layout).toContain("headerInline?: boolean");
    expect(header).toContain("flex flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2");
    expect(keysPage).toContain("<SectionPageLayout headerInline>");
  });
});

describe("usage filters", () => {
  const CONTROLS = read("src", "components", "usage", "UsageFilterControls.tsx");

  it("declares the box and chip as constants with mobile touch heights", () => {
    expect(CONTROLS).toContain(
      "inline-flex min-h-11 max-w-full flex-wrap items-center gap-0.5 rounded-lg bg-muted p-1 sm:min-h-8",
    );
    expect(CONTROLS).toMatch(
      /inline-flex h-11 items-center justify-center whitespace-nowrap rounded-md px-3 text-xs transition-colors sm:h-6 sm:px-2\.5/,
    );
    expect(CONTROLS).toMatch(/const filterSelect =\s*"h-11 /);
    expect(CONTROLS).toMatch(/const filterButton =\s*"h-11 /);
  });

  it("shares the filter box across usage surfaces", () => {
    for (const file of ["UsageRangePicker.tsx", "UsageViewTabs.tsx", "UsageScopePicker.tsx"]) {
      const source = read("src", "components", "usage", file);
      expect(source, file).toContain('from "@/components/usage/UsageFilterControls"');
    }
  });
});

describe("docs and admin index", () => {
  it("admin hubs use underline tabs instead of an old pill track", () => {
    for (const file of ["ProvidersShell.tsx", "AccountsShell.tsx"]) {
      const shell = read("src", "components", "admin", file);
      expect(shell, file).toContain("border-b border-border");
      expect(shell, file).toContain("border-b-2");
    }
  });

  it("docs uses a left chapter outline and a clear title", () => {
    const docs = read("src", "components", "docs", "UserDocsApp.tsx");
    expect(docs).toContain("lg:grid-cols-[14.5rem_minmax(0,1fr)]");
    expect(docs).toContain("lg:sticky lg:top-14");
  });
});

describe("assistant collapsible workbench", () => {
  const chat = read("src", "app", "(user)", "dashboard", "assistant", "AssistantChat.tsx");
  const history = read("src", "features", "assistant", "components", "AssistantHistoryPane.tsx");
  const drawers = read("src", "features", "assistant", "components", "AssistantDrawers.tsx");
  const session = read("src", "features", "assistant", "hooks", "useAssistantSession.ts");

  it("renders the collapsible inline history pane and no permanent context pane", () => {
    expect(chat).toContain("<AssistantHistoryPane");
    expect(chat).toContain("<AssistantDrawers");
    expect(chat).not.toContain("AssistantContextPane");
    expect(history).toContain('id="assistant-history-pane"');
    expect(history).toContain("hidden w-60 shrink-0 flex-col border-r border-border bg-sidebar lg:flex");
  });

  it("wires the history toggle and mutually exclusive history/settings/pending drawers", () => {
    expect(chat).toContain('window.matchMedia("(min-width: 1024px)")');
    expect(chat).toContain("setHistoryOpen(true);");
    expect(chat).toContain("onClick={() => setPendingOpen(true)}");
    expect(chat).toContain("onClick={() => setSettingsOpen(true)}");
    expect(chat).not.toContain("openDrawer(");
    expect(session).toContain("if (open) { setHistoryOpen(false); setPendingOpenRaw(false); }");
    expect(session).toContain("if (open) { setHistoryOpen(false); setSettingsOpenRaw(false); }");
    expect(session).toContain("if (open) { setSettingsOpenRaw(false); setPendingOpenRaw(false); }");
    expect(drawers).toContain("<Sheet open={historyOpen} onOpenChange={setHistoryOpen}>");
    expect(drawers).toContain('side="left"');
    expect(drawers).toContain("lg:hidden");
    expect(drawers).toContain("<AssistantThreadList");
    expect(drawers).toContain("<Sheet open={settingsOpen} onOpenChange={setSettingsOpen}>");
    expect(drawers).toContain("<Sheet open={pendingOpen} onOpenChange={setPendingOpen}>");
  });

  it("uses the shared Lucide icon set", () => {
    const composer = read("src", "features", "assistant", "components", "Composer.tsx");
    const icons = `${chat}\n${composer}`;
    for (const icon of ["Plus", "Settings", "Square", "ArrowUp"]) {
      expect(icons).toMatch(new RegExp(`\\b${icon}\\b`));
    }
    expect((icons.match(/from "lucide-react"/g) ?? []).length).toBe(2);
    expect(icons).not.toContain('viewBox="0 0 24 24"');
  });
});
