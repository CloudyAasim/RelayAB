/**
 * Mobile interface guards.
 *
 * The phone layout is the one most readers open the dashboard on, so the
 * controls and charts are mobile-first: thumb-sized targets, stacked filter
 * rows, charts that scroll instead of collapsing into hairlines, and a
 * heatmap that opens on the latest weeks.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

describe("mobile usage filters", () => {
  const controls = read("src", "components", "usage", "UsageFilterControls.tsx");
  const range = read("src", "components", "usage", "UsageRangePicker.tsx");
  const scope = read("src", "components", "usage", "UsageScopePicker.tsx");
  const usagePage = read("src", "app", "(user)", "dashboard", "usage", "page.tsx");
  const admin = read("src", "app", "(admin)", "admin", "usage", "page.tsx");

  it("stacks each labelled row and enlarges the tap targets on phones", () => {
    expect(controls).toContain("min-h-11 max-w-full");
    expect(controls).toContain("sm:min-h-8");
    expect(controls).toMatch(/inline-flex h-11 .* sm:h-6/);
    expect(controls).toMatch(/filterSelect =[\s\S]{0,20}"h-11 /);
    expect(controls).toMatch(/filterButton =[\s\S]{0,20}"h-11 /);
    expect(controls).toContain("flex w-full min-w-0 flex-col items-stretch gap-1 sm:w-auto sm:flex-row");
  });

  it("lets the custom range and entity picker use the full phone width", () => {
    expect(range).toContain("w-full max-w-full min-w-0");
    expect(range).toContain("sm:w-auto");
    expect(range).toContain("min-w-0 flex-1 items-center justify-between");
    expect(scope).toContain('className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto"');
    expect(scope).toContain('cn(filterSelect, "flex-1 sm:flex-none")');
  });

  it("stacks the filter bar and moves the reset link below it on phones", () => {
    for (const [name, src] of [
      ["usage page", usagePage],
      ["admin usage", admin],
    ] as const) {
      expect(src, name).toContain('className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3"');
      expect(src, name).toContain('className="flex w-full min-w-0 flex-1 flex-col gap-2 sm:w-auto sm:flex-row');
    }
  });
});

describe("mobile usage visuals", () => {
  const hero = read("src", "components", "usage", "UsageHeroPanel.tsx");
  const chart = read("src", "components", "usage", "UsageBarChart.tsx");
  const heat = read("src", "components", "usage", "UsageHeatmap.tsx");
  const report = read("src", "components", "usage", "UsageReportView.tsx");
  const summary = read("src", "components", "usage", "UsageAccountSummary.tsx");
  const table = read("src", "components", "usage", "UsageBreakdownTable.tsx");
  const plans = read("src", "app", "(user)", "dashboard", "plans", "page.tsx");

  it("keeps mobile padding tight and drops the secondary totals strip", () => {
    expect(hero).not.toContain("secondary");
    expect(hero).not.toContain("usage.table.requests");
    expect(hero).toContain("rounded-md border border-border bg-card p-4 sm:p-5");
    expect(hero).toContain("gap-2.5 sm:gap-3");
  });

  it("fits the bar chart on a phone without inner scrollbars and trims axis labels", () => {
    expect(chart).not.toContain("overflow-x-auto");
    expect(chart).not.toContain("minWidth: `${points.length * 8}px`");
    expect(chart).toContain("hidden sm:inline");
    expect(chart).toContain("whitespace-nowrap tabular-nums");
    expect(chart).toContain('addEventListener("pointerdown"');
    expect(chart).toContain('event.key === "Escape"');
    expect(chart).toContain("tooltipAnchor(shownIndex)");
    expect(chart).toContain("w-max max-w-full");
    expect(chart).toContain("whitespace-nowrap font-medium");
    expect(chart).not.toContain('className="flex flex-wrap gap-x-2 gap-y-0.5 text-muted-foreground"');
    expect(chart).toMatch(/const plotHeight = compact \? "min-h-20" : "min-h-36 sm:min-h-40"/);
  });

  it("measures the container and shows whole newest weeks, with a month header", () => {
    expect(heat).toContain('"use client"');
    expect(heat).toContain("ResizeObserver");
    expect(heat).toContain("Math.floor((width + GAP) / STEP)");
    expect(heat).toContain("weeks.slice(-Math.max(1, visibleCount))");
    expect(heat).toContain("monthLabels");
    expect(heat).toContain("weekMonth");
    // Whole columns only — no clipped partial week and no inner scrollbar.
    expect(heat).not.toContain("flex-row-reverse");
    expect(heat).not.toContain("overflow-x-auto");
    expect(heat).not.toContain("overflow-hidden");
    expect(heat).toContain("text-base font-semibold tabular-nums text-foreground sm:text-lg");
    expect(heat).not.toContain("mt-3 min-w-0 flex-1");
    expect(heat).not.toContain("usage.heat.subtitle");
    expect(heat).not.toContain("usage.heat.caption");
    expect(heat).toContain("mt-2 flex flex-wrap items-center justify-end gap-1.5");
    expect(heat).toContain("h-3.5 w-3.5 rounded-[3px]");
  });

  it("keeps the report padding and gaps compact on phones", () => {
    expect(report).toContain("grid gap-3 sm:gap-4");
    expect(report).toContain('compact ? "rounded-md border border-border bg-card p-3" : "rounded-md border border-border bg-card p-4 sm:p-5"');
  });

  it("uses two-up account figures and non-wrapping numbers in the breakdown", () => {
    expect(summary).toContain('3: "grid-cols-2 sm:grid-cols-3"');
    expect(summary).toContain("hidden h-9 w-9 shrink-0 items-center justify-center rounded-md sm:flex");
    expect(table).toContain("whitespace-nowrap text-right tabular-nums");
  });

  it("keeps the plan cards on the same shared, mobile-ready report", () => {
    expect(plans).toContain("<UsageReportView");
    expect(plans).toContain("compact");
    expect(plans).toContain("embedded");
  });
});

describe("mobile app shell", () => {
  it("insets dialogs from the screen edges instead of touching them", () => {
    const modal = read("src", "components", "ui", "Modal.tsx");
    expect(modal).toContain("w-[calc(100%-1.5rem)]");
  });

  it("truncates long site names in the sidebar and narrow topbar", () => {
    const header = read("src", "components", "layouts", "AuthenticatedLayout.tsx");
    expect(header).toContain('<Link href="/" className="flex min-w-0 items-center gap-2">');
    expect(header).toContain("truncate text-sm font-semibold tracking-tight");
    expect(header).toContain('<div className="min-w-0 lg:hidden">{brand}</div>');
    expect(header).toContain('className={cn("flex h-14 items-center border-b border-border", collapsed ? "justify-center px-0" : "justify-center px-0 lg:justify-start lg:px-4")}');
  });

  it("keeps the page rhythm compact and the title screen-reader-only", () => {
    const layout = read("src", "components", "layouts", "SectionPageLayout.tsx");
    const header = read("src", "components", "shared", "PageHeader.tsx");
    expect(layout).toContain("space-y-3 sm:space-y-4");
    expect(header).toContain('<h2 className="sr-only">');
    expect(header).not.toContain("text-xl font-semibold leading-[1.2]");
    expect(header).toContain("{actions != null && (");
    expect(header).toContain("{breadcrumb &&");
    expect(header).toContain("description,");
  });});

describe("mobile usage filter toggle", () => {
  const toggle = read("src", "components", "usage", "UsageFilterToggle.tsx");
  const usagePage = read("src", "app", "(user)", "dashboard", "usage", "page.tsx");
  const admin = read("src", "app", "(admin)", "admin", "usage", "page.tsx");
  const dict = read("src", "lib", "i18n", "dict.ts");

  it("folds the filter controls behind a labelled summary row at every width", () => {
    expect(toggle).toContain('"use client"');
    expect(toggle).toContain("aria-expanded={open}");
    expect(toggle).toContain("aria-controls={panelId}");
    expect(toggle).not.toContain("sm:hidden");
    expect(toggle).not.toContain("sm:block");
    expect(toggle).toContain('open ? "block" : "hidden"');
    expect(toggle).toContain("transition-transform");
    expect(toggle).toContain("rotate-180");
    expect(toggle).toContain("useState(false)");
  });

  it("is used on both usage surfaces with the active slice as its summary", () => {
    for (const [name, src] of [
      ["usage page", usagePage],
      ["admin usage", admin],
    ] as const) {
      expect(src, name).toContain("<UsageFilterToggle");
      expect(src, name).toContain('label={t("usage.filters.title")}');
      expect(src, name).toContain("summary={[");
      expect(src, name).toContain('usage.filters.title');
    }
    expect(dict).toContain('"usage.filters.title": "筛选"');
    expect(dict).toContain('"usage.filters.title": "Filters"');
  });
});


describe("web search card stays side-by-side on phones", () => {
  const card = read("src", "components", "usage", "UsageWebSearchCard.tsx");

  it("lays the three figures out in three columns at every width", () => {
    expect(card).toContain('className="grid grid-cols-3 gap-2 sm:gap-3"');
    expect(card).not.toContain("sm:grid-cols-3");
    expect(card).toContain("truncate text-xs text-muted-foreground");
  });
});


describe("dashboard and usage density controls", () => {
  const keysPage = read("src", "app", "(user)", "dashboard", "keys", "page.tsx");
  const usagePage = read("src", "app", "(user)", "dashboard", "usage", "page.tsx");
  const admin = read("src", "app", "(admin)", "admin", "usage", "page.tsx");
  const hero = read("src", "components", "usage", "UsageHeroPanel.tsx");
  const chart = read("src", "components", "usage", "UsageBarChart.tsx");
  const allocation = read("src", "app", "(user)", "dashboard", "AllocationSummary.tsx");
  const expandable = read("src", "app", "(user)", "dashboard", "ExpandableTableRows.tsx");
  const panel = read("src", "components", "usage", "UsageCollapsiblePanel.tsx");

  it("collapses the breakdown by default on both usage surfaces", () => {
    expect(panel).toContain("defaultOpen = false");
    expect(panel).toContain("aria-expanded={open}");
    expect(usagePage).toContain("<UsageCollapsiblePanel title={t(\"usage.breakdown.title\")} meta={rangeLabel}>");
    expect(admin).toContain("<UsageCollapsiblePanel title={t(\"usage.breakdown.title\")} meta={rangeLabel}>");
    expect(usagePage).not.toContain("<CardHeader title={t(\"usage.breakdown.title\")}");
    expect(admin).not.toContain("<CardHeader title={t(\"usage.breakdown.title\")}");
  });

  it("shows the assistant row plus two keys, folding the rest", () => {
    expect(keysPage).toContain("<ExpandableTableRows");
    expect(keysPage).toContain("initial={2}");
    expect(keysPage).toContain('moreLabel={t("dashboard.apiKeys.showMore"');
    expect(expandable).toContain("rows.slice(0, initial)");
    expect(expandable).toContain("aria-expanded={open}");
    expect(expandable).toContain("colSpan={colSpan}");
  });

  it("removes the lifetime stat tiles and simplifies the hero context", () => {
    expect(usagePage).not.toContain("StatCard");
    expect(usagePage).not.toContain("dashboard.stat.tokensUsed");
    expect(usagePage).not.toContain("dashboard.stat.creditsUsed");
    expect(usagePage).toContain('contextLabel={scope === "all" ? rangeLabel : `${scopeLabel} · ${rangeLabel}`}');
    expect(admin).toContain('contextLabel={scope === "all" ? rangeLabel : `${scopeLabel} · ${rangeLabel}`}');
    expect(hero).not.toContain("secondary");
  });

  it("drops the duplicate detail line from the bar tooltip", () => {
    expect(chart).not.toContain('className="flex flex-wrap gap-x-2 gap-y-0.5 text-muted-foreground"');
    expect(chart).toContain('className="whitespace-nowrap font-medium"');
  });

  it("keeps the allowed-models meta internally as it was, but aligns the whole block left", () => {
    // Internal alignment restored to the original markup.
    expect(allocation).toContain('function Meta({ icon, label, value }');
    expect(allocation).toContain('function Meta({ icon, label, value }');
    expect(allocation).toContain('className="min-w-0 sm:max-w-xs sm:text-right"');
    expect(allocation).toContain('className="flex items-center gap-1.5 text-xs text-muted-foreground sm:justify-end"');
    expect(allocation).toContain("rounded-lg border border-border bg-card p-3 sm:p-4");
  });

  it("keeps the page title and action on one row on phones", () => {
    const layout = read("src", "components", "layouts", "SectionPageLayout.tsx");
    const header = read("src", "components", "shared", "PageHeader.tsx");
    expect(layout).toContain("headerInline?: boolean");
    expect(layout).toContain("headerInline");
    expect(header).toContain("flex flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2");
    expect(keysPage).toContain("<SectionPageLayout headerInline>");
    expect(read("src", "app", "(user)", "dashboard", "plans", "page.tsx")).toContain("<SectionPageLayout headerInline className=\"space-y-4\">");
  });

  it("left-aligns the plan range selector", () => {
    const plans = read("src", "app", "(user)", "dashboard", "plans", "page.tsx");
    expect(plans).toContain('className="flex justify-start"');
    expect(plans).not.toContain('className="flex justify-end"');
  });
});


describe("mobile admin headers and assistant credential prompt", () => {
  it("keeps provider and account hub titles and actions on one row", () => {
    for (const file of [
      ["src", "components", "admin", "ProvidersShell.tsx"],
      ["src", "components", "admin", "AccountsShell.tsx"],
    ] as const) {
      const src = read(...file);
      expect(src, file.join("/")).toContain("<SectionPageLayout headerInline>");
    }
  });

  it("stacks the credential prompt copy above its actions on phones", () => {
    const prompt = read("src", "app", "(user)", "dashboard", "AssistantCredentialPrompt.tsx");
    expect(prompt).toContain("flex flex-col gap-2.5 rounded-lg");
    expect(prompt).toContain("sm:flex-row sm:items-center sm:p-3");
    expect(prompt).toContain("flex min-w-0 items-start gap-2.5 sm:flex-1 sm:items-center");
    expect(prompt).toContain('className="flex shrink-0 flex-wrap items-center gap-2"');
  });

  it("keeps the assistant key row labels on one line on phones", () => {
    const keysPage = read("src", "app", "(user)", "dashboard", "keys", "page.tsx");
    expect(keysPage).toContain("whitespace-nowrap rounded-sm bg-primary/10 px-1.5 py-0.5");
    expect(keysPage).toContain("mt-1 break-words text-xs text-muted-foreground");
  });
});
