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
  const dashboard = read("src", "app", "(user)", "dashboard", "page.tsx");
  const admin = read("src", "app", "(admin)", "admin", "usage", "page.tsx");

  it("stacks each labelled row and enlarges the tap targets on phones", () => {
    expect(controls).toContain("min-h-9 max-w-full");
    expect(controls).toContain("sm:min-h-8");
    expect(controls).toMatch(/inline-flex h-7 .* sm:h-6/);
    expect(controls).toMatch(/filterSelect =[\s\S]{0,20}"h-9 /);
    expect(controls).toMatch(/filterButton =[\s\S]{0,20}"h-9 /);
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
      ["dashboard", dashboard],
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

  it("wraps hero statistics into two columns and keeps mobile padding tight", () => {
    expect(hero).toContain("grid grid-cols-2 gap-x-3 gap-y-1");
    expect(hero).toContain("p-2.5 shadow-paper sm:p-4");
    expect(hero).toContain("gap-2.5 sm:gap-3");
  });

  it("fits the bar chart on a phone without inner scrollbars and trims axis labels", () => {
    expect(chart).not.toContain("overflow-x-auto");
    expect(chart).not.toContain("minWidth: `${points.length * 8}px`");
    expect(chart).toContain("hidden sm:inline");
    expect(chart).toContain("whitespace-nowrap tabular-nums");
    expect(chart).toContain('addEventListener("pointerdown"');
    expect(chart).toContain('event.key === "Escape"');
    expect(chart).toContain("w-max max-w-[min(17rem,calc(100vw-2rem))]");
    expect(chart).toContain('className="flex flex-wrap gap-x-2 gap-y-0.5 text-muted-foreground"');
    expect(chart).toContain('className="whitespace-nowrap"');
    expect(chart).not.toContain("break-words rounded-md");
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
    expect(report).toContain('className={compact ? "p-2.5 sm:p-3" : "p-2.5 sm:p-4"}');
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

  it("truncates long site names in the narrow header", () => {
    const header = read("src", "components", "layouts", "AppHeader.tsx");
    expect(header).toContain("flex min-w-0 items-center gap-2");
    expect(header).toContain('<span className="truncate">{siteName}</span>');
  });

  it("tightens the page rhythm on phones", () => {
    const layout = read("src", "components", "layouts", "SectionPageLayout.tsx");
    expect(layout).toContain("space-y-4 sm:space-y-6");
    expect(layout).toContain("text-lg font-semibold tracking-tight text-foreground sm:text-xl");
  });
});

describe("mobile usage filter toggle", () => {
  const toggle = read("src", "components", "usage", "UsageFilterToggle.tsx");
  const dashboard = read("src", "app", "(user)", "dashboard", "page.tsx");
  const admin = read("src", "app", "(admin)", "admin", "usage", "page.tsx");
  const dict = read("src", "lib", "i18n", "dict.ts");

  it("folds the filter controls behind a labelled summary row on phones", () => {
    expect(toggle).toContain('"use client"');
    expect(toggle).toContain("aria-expanded={open}");
    expect(toggle).toContain("aria-controls={panelId}");
    expect(toggle).toContain("sm:hidden");
    expect(toggle).toContain('open ? "block" : "hidden"');
    expect(toggle).toContain("sm:block");
    expect(toggle).toContain("transition-transform");
    expect(toggle).toContain("rotate-180");
  });

  it("is used on both usage surfaces with the active slice as its summary", () => {
    for (const [name, src] of [
      ["dashboard", dashboard],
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
