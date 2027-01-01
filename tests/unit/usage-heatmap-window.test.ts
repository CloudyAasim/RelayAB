/**
 * The heatmap is a trailing calendar, not a slice of the selected range.
 *
 * A 7-day filter turned it into a single narrow column before; the pages now
 * load a separate 26-week day series for it while the chart and totals keep
 * following the filter.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { trailingWeeksRange } from "@/lib/usage/report";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

describe("trailingWeeksRange", () => {
  it("spans exactly the requested number of weeks ending at local today", () => {
    const range = trailingWeeksRange(26, -480, new Date("2026-12-19T04:00:00.000Z"));
    expect(range.key).toBe("custom");
    expect(range.grain).toBe("day");
    const span = Date.parse(range.toIso!) - Date.parse(range.fromIso!);
    expect(span).toBe(26 * 7 * 24 * 60 * 60 * 1000);
  });
});

describe("pages give the heatmap its own wider series", () => {
  it("defines a cached 26-week loader", () => {
    const load = read("src", "lib", "usage", "load.ts");
    expect(load).toContain("export const HEATMAP_WEEKS = 26;");
    expect(load).toContain("export async function loadHeatmapSeriesCached");
    expect(load).toContain("trailingWeeksRange(HEATMAP_WEEKS");
  });

  it("passes heatmapPoints on dashboard, admin usage and plan cards", () => {
    for (const parts of [
      ["src", "app", "(user)", "dashboard", "usage", "page.tsx"],
      ["src", "app", "(admin)", "admin", "usage", "page.tsx"],
      ["src", "app", "(user)", "dashboard", "plans", "page.tsx"],
    ] as const) {
      const src = read(...parts);
      expect(src, parts.join("/")).toContain("loadHeatmapSeriesCached");
      expect(src, parts.join("/")).toContain("heatmapPoints={");
    }
    const view = read("src", "components", "usage", "UsageReportView.tsx");
    expect(view).toContain("heatmapPoints?: UsageSeriesPoint[]");
    expect(view).toContain("heatmapPoints && heatmapPoints.length > 0 ? heatmapPoints : points");
  });

  it("fits whole weeks from newest backwards instead of clipping a column", () => {
    const heat = read("src", "components", "usage", "UsageHeatmap.tsx");
    expect(heat).not.toContain("compact ? 13 : MAX_WEEKS");
    expect(heat).toContain("ResizeObserver");
    expect(heat).toContain("visibleWeeks = weeks.slice(-Math.max(1, visibleCount))");
    expect(heat).toContain("monthLabels.map");
    expect(heat).not.toContain("overflow-hidden");
  });
});

describe("the breakdown's first column never wraps one character per line", () => {
  it("keeps item labels and totals on one line", () => {
    const table = read("src", "components", "usage", "UsageBreakdownTable.tsx");
    expect(table).toContain('<TH className="whitespace-nowrap">{headers.item}</TH>');
    expect(table).toContain('<TD className="whitespace-nowrap">');
    expect(table).toContain('whitespace-nowrap text-muted-foreground">{totalLabel}');
  });
});
