import { cn, formatCredits, formatNumber } from "@/lib/utils";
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
  hideCredits?: boolean;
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
  hideCredits = false,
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

  const secondary = [
    { key: "requests", label: translate(locale, "usage.table.requests"), value: formatNumber(summary.requests, locale) },
    { key: "tokens", label: translate(locale, "usage.table.tokens"), value: formatNumber(summary.totalTokens, locale) },
    ...(hideCredits
      ? []
      : [
          {
            key: "credits",
            label: translate(locale, "usage.table.credits"),
            value: formatCredits(summary.creditsUsed, locale),
          },
        ]),
    ...(summary.images > 0
      ? [
          {
            key: "images",
            label: translate(locale, "usage.table.images"),
            value: formatNumber(summary.images, locale),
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
        "grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-0 lg:divide-x lg:divide-border",
        embedded
          ? "rounded-lg bg-muted/25 p-3 sm:p-4"
          : "rounded-lg border border-border bg-card p-3 shadow-paper sm:p-5",
        compact && "gap-3 p-3 sm:p-4",
      )}
    >
      {/* ---- the headline figure ---- */}
      <div className={cn("min-w-0", compact ? "lg:pr-4" : "lg:pr-5")}>
        <p className="text-xs font-medium text-muted-foreground">{contextLabel}</p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span
            className={cn(
              "font-semibold tracking-tight text-foreground tabular-nums",
              compact ? "text-2xl sm:text-3xl" : "text-3xl sm:text-4xl",
            )}
          >
            {formatUsageMetric(totalMetric, metric, locale)}
          </span>
          <span className="text-sm text-muted-foreground">{metricLabel}</span>
        </p>
        <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs text-muted-foreground sm:flex sm:flex-wrap sm:gap-x-3 sm:gap-y-1">
          {secondary.map((item) => (
            <span key={item.key}>
              {item.label} <span className="tabular-nums text-foreground">{item.value}</span>
            </span>
          ))}
        </div>
      </div>

      {/* ---- where the metric went ---- */}
      <div
        className={cn(
          "min-w-0 border-t border-border pt-3 sm:pt-4 lg:border-t-0 lg:pt-0",
          compact ? "lg:px-4" : "lg:px-5",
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
            <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
              {segments.map((segment) => (
                <span
                  key={segment.id}
                  className={cn(segment.color, "h-full first:rounded-l-full last:rounded-r-full")}
                  style={{ width: `${Math.max(1, (segment.value / shareTotal) * 100)}%` }}
                  title={`${segment.label} · ${formatUsageMetric(segment.value, metric, locale)}`}
                />
              ))}
            </div>
            <ul className="mt-2 grid gap-x-4 gap-y-1.5 sm:grid-cols-2 sm:gap-y-1">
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
          "min-w-0 border-t border-border pt-3 sm:pt-4 lg:border-t-0 lg:pt-0",
          compact ? "lg:pl-4" : "lg:pl-5",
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
        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-foreground transition-[width]"
            style={{ width: `${hit === null ? 0 : Math.max(0, Math.min(100, hit.rate * 100))}%` }}
          />
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{cacheHint}</p>
      </div>
    </div>
  );
}
