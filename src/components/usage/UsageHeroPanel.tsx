import { cn, formatNumber } from "@/lib/utils";
import { translate, type Locale } from "@/lib/i18n/dict";
import {
  cacheHitRate,
  formatUsageMetric,
  metricValue,
  type UsageMetric,
  type UsageSummary,
} from "@/lib/usage/report";
import type { UsageBreakdownRow } from "./UsageBreakdownTable";

interface Props {
  summary: UsageSummary;
  metric: UsageMetric;
  metricLabel: string;
  locale: Locale;
  /** e.g. "全部来源 · 近 7 天" — the slice the numbers describe. */
  contextLabel: string;
  /** Already sorted by the selected metric (desc). */
  shareRows: UsageBreakdownRow[];
  /** Shorter type and tighter padding for the plan cards. */
  compact?: boolean;
  /** Drop the outer border/shadow when the caller already is a card. */
  embedded?: boolean;
}

const SERIES_BG = ["bg-chart-1", "bg-chart-2", "bg-chart-3", "bg-chart-4", "bg-chart-5"];

/**
 * The top band of a usage report.
 *
 * Three questions side by side, the way the reference dashboard answers them:
 * how much in the selected metric, where it was used (a stacked share bar by
 * the current breakdown group), and how much input the cache saved. The three
 * columns stack on narrow screens and are divided by hairlines on wide ones,
 * so the band reads as one surface rather than three cards.
 */
export function UsageHeroPanel({
  summary,
  metric,
  metricLabel,
  locale,
  contextLabel,
  shareRows,
  compact = false,
  embedded = false,
}: Props) {
  const totalMetric = metricValue(summary, metric);
  const hit = cacheHitRate(summary);

  const positive = shareRows
    .map((row) => ({ row, value: metricValue(row, metric) }))
    .filter((item) => item.value > 0);
  const shareTotal = positive.reduce((sum, item) => sum + item.value, 0);
  const top = positive.slice(0, 4);
  const rest = positive.slice(4).reduce((sum, item) => sum + item.value, 0);
  const segments = [
    ...top.map((item, index) => ({
      id: item.row.id,
      label: item.row.label,
      value: item.value,
      color: SERIES_BG[index % SERIES_BG.length],
    })),
    ...(rest > 0
      ? [
          {
            id: "__other",
            label: translate(locale, "usage.share.other"),
            value: rest,
            color: SERIES_BG[4],
          },
        ]
      : []),
  ];

  const cacheLabel =
    hit === null
      ? translate(locale, "usage.stat.cacheUnreported")
      : `${(hit.rate * 100).toFixed(1)}%`;
  const cacheHint =
    hit === null
      ? translate(locale, "usage.stat.cacheUnreportedHint")
      : translate(locale, "usage.stat.cacheHitHint", {
          cached: formatNumber(hit.cachedTokens, locale),
          prompt: formatNumber(hit.reportedPromptTokens, locale),
          reported: formatNumber(hit.reportedRequests, locale),
        });

  return (
    <div
      className={cn(
        "grid gap-2.5 sm:gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-0 lg:divide-x lg:divide-border",
        embedded
          ? "rounded bg-muted/30 p-3 sm:p-4"
          : "rounded-md border border-border bg-card p-4 sm:p-5",
        compact && "gap-2.5 p-3 sm:p-3",
      )}
    >
      {/* ---- the headline figure ---- */}
      <div className={cn("min-w-0", compact ? "lg:pr-4" : "lg:pr-5")}>
        <p className="font-mono text-xs uppercase tracking-[0.1em] text-muted-foreground">{contextLabel}</p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span
            className={cn(
              "font-serif font-medium tracking-tight text-foreground tabular-nums",
              compact ? "text-3xl sm:text-4xl" : "text-4xl sm:text-5xl",
            )}
          >
            {formatUsageMetric(totalMetric, metric, locale)}
          </span>
          <span className="text-sm text-muted-foreground">{metricLabel}</span>
        </p>
      </div>

      {/* ---- where the metric went ---- */}
      <div
        className={cn(
          "min-w-0 border-t border-border pt-2.5 sm:pt-3 lg:border-t-0 lg:pt-0",
          compact ? "lg:px-3" : "lg:px-4",
        )}
      >
        <p className="text-xs font-medium text-foreground">
          {translate(locale, "usage.share.title", { metric: metricLabel })}
        </p>
        {segments.length === 0 || shareTotal <= 0 ? (
          <p className="mt-3 text-xs text-muted-foreground">
            {translate(locale, "usage.share.empty")}
          </p>
        ) : (
          <>
            <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-muted">
              {segments.map((segment) => (
                <span
                  key={segment.id}
                  className={cn(segment.color, "h-full first:rounded-l-full last:rounded-r-full")}
                  style={{ width: `${Math.max(1, (segment.value / shareTotal) * 100)}%` }}
                  title={`${segment.label} · ${formatUsageMetric(segment.value, metric, locale)}`}
                />
              ))}
            </div>
            <ul className="mt-1.5 grid gap-x-3 gap-y-1 sm:grid-cols-2">
              {segments.map((segment) => (
                <li key={segment.id} className="flex min-w-0 items-center gap-1.5 text-xs">
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", segment.color)} aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-foreground" title={segment.label}>
                    {segment.label}
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {formatUsageMetric(segment.value, metric, locale)}
                  </span>
                  <span className="w-12 shrink-0 text-right tabular-nums text-muted-foreground">
                    {((segment.value / shareTotal) * 100).toFixed(1)}%
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {/* ---- cache hit rate ---- */}
      <div
        className={cn(
          "min-w-0 border-t border-border pt-2.5 sm:pt-3 lg:border-t-0 lg:pt-0",
          compact ? "lg:pl-3" : "lg:pl-4",
        )}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
          <p className="text-xs font-medium text-muted-foreground">
            {translate(locale, "usage.stat.cacheHit")}
          </p>
          <p className="text-xl font-semibold tabular-nums text-foreground sm:text-2xl">
            {cacheLabel}
          </p>
        </div>
        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-foreground transition-[width]"
            style={{ width: `${hit === null ? 0 : Math.max(0, Math.min(100, hit.rate * 100))}%` }}
          />
        </div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{cacheHint}</p>
      </div>
    </div>
  );
}
