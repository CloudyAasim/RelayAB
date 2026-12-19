import type { Locale } from "@/lib/i18n/dict";
import { translate } from "@/lib/i18n/dict";
import {
  formatUsageMetric,
  usagePace,
  type UsageGrain,
  type UsageMetric,
  type UsageSeriesPoint,
  type UsageSummary,
} from "@/lib/usage/report";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/Card";
import { UsageBarChart } from "./UsageBarChart";
import { UsageHeatmap } from "./UsageHeatmap";
import { UsageHeroPanel } from "./UsageHeroPanel";
import type { UsageBreakdownRow } from "./UsageBreakdownTable";

interface Props {
  summary: UsageSummary;
  points: UsageSeriesPoint[];
  grain: UsageGrain;
  metric: UsageMetric;
  metricLabel: string;
  locale: Locale;
  /** e.g. "全部来源 · 近 7 天" — the slice the numbers describe. */
  contextLabel: string;
  /** The human name of the active window, shown beside the chart title. */
  rangeLabel: string;
  /** Already sorted by the selected metric (desc). */
  shareRows: UsageBreakdownRow[];
  /** Daily series for the heatmap (a wider window than the selected range). */
  heatmapPoints?: UsageSeriesPoint[];
  /** Plan usage is paid upstream, so every credits figure is zero there. */
  hideCredits?: boolean;
  /** Shorter bands for use inside a plan card. */
  compact?: boolean;
  /** Drop the outer surfaces when the caller already is a card (plan cards). */
  embedded?: boolean;
}

/**
 * The whole usage report in one block: headline + share + cache band, then the
 * trend chart beside the calendar heatmap.
 *
 * Every surface that shows usage — `/dashboard`, `/admin/usage` and the plan
 * cards on `/dashboard/plans` — renders this component rather than composing
 * the pieces by hand, so a change to the usage visual language reaches all
 * three places at once instead of leaving the plan cards on an older layout.
 */
export function UsageReportView({
  summary,
  points,
  grain,
  metric,
  metricLabel,
  locale,
  contextLabel,
  rangeLabel,
  shareRows,
  heatmapPoints,
  hideCredits = false,
  compact = false,
  embedded = false,
}: Props) {
  const pace = usagePace(points, metric);
  const labels = {
    credits: translate(locale, "usage.table.credits"),
    tokens: translate(locale, "usage.table.tokens"),
    requests: translate(locale, "usage.table.requests"),
    images: translate(locale, "usage.table.images"),
  };
  const paceLabel = translate(locale, "usage.chart.average", {
    unit: translate(
      locale,
      grain === "hour" ? "usage.chart.grainHour" : "usage.chart.grainDay",
    ),
    value: formatUsageMetric(pace.average, metric, locale),
    peak: formatUsageMetric(pace.peak, metric, locale),
  });

  const panel = (
    <div
      className={cn(
        "grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]",
        compact && "gap-2.5 sm:gap-3",
      )}
    >
      <div className="flex min-w-0 flex-col">
        <div className="mb-1.5 flex shrink-0 items-baseline justify-between gap-3">
          <h3 className="text-sm font-semibold tracking-tight text-foreground">
            {translate(locale, "usage.chart.title")}
          </h3>
          <span className="shrink-0 text-xs text-muted-foreground">{rangeLabel}</span>
        </div>
        <UsageBarChart
          points={points}
          grain={grain}
          metric={metric}
          metricLabel={metricLabel}
          labels={labels}
          paceLabel={paceLabel}
          emptyLabel={translate(locale, "usage.empty")}
          hideCredits={hideCredits}
          compact={compact}
        />
      </div>
      <div
        className={cn(
          "min-w-0 border-t border-border pt-2.5 sm:pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0",
          compact && "lg:pl-3",
        )}
      >
        <UsageHeatmap
          points={heatmapPoints && heatmapPoints.length > 0 ? heatmapPoints : points}
          grain={heatmapPoints && heatmapPoints.length > 0 ? "day" : grain}
          metric={metric}
          metricLabel={metricLabel}
          locale={locale}
        />
      </div>
    </div>
  );

  return (
    <>
      <UsageHeroPanel
        summary={summary}
        metric={metric}
        metricLabel={metricLabel}
        locale={locale}
        contextLabel={contextLabel}
        shareRows={shareRows}
        hideCredits={hideCredits}
        compact={compact}
        embedded={embedded}
      />
      {embedded ? (
        <div className={cn("pt-2.5", compact && "pt-2")}>{panel}</div>
      ) : (
        <Card padded={false} className={compact ? "p-2.5 sm:p-3" : "p-2.5 sm:p-4"}>
          {panel}
        </Card>
      )}
    </>
  );
}
