"use client";

import { useState } from "react";
import {
  bucketLabel,
  formatUsageMetric,
  metricValue,
  type UsageGrain,
  type UsageMetric,
  type UsageSeriesPoint,
  type UsageSummary,
} from "@/lib/usage/report";
import type { Locale } from "@/lib/i18n/dict";
import { useLocale } from "@/components/i18n/I18nProvider";
import { cn, formatCredits, formatNumber } from "@/lib/utils";

function formatMetric(value: number, metric: UsageMetric, locale: Locale): string {
  return formatUsageMetric(value, metric, locale);
}

interface Props {
  points: UsageSeriesPoint[];
  grain: UsageGrain;
  metric: UsageMetric;
  /** Localized name of the selected metric ("积分" / "Tokens" / "请求次数"). */
  metricLabel: string;
  /** Window totals, shown above the chart with the selected metric emphasized. */
  summary?: UsageSummary;
  labels: { credits: string; tokens: string; requests: string; images: string };
  /** "平均每 {unit} ≈ {value}（峰值 {peak}）" — the pace, already substituted. */
  paceLabel: string;
  emptyLabel: string;
  /**
   * Drop the credits figure everywhere it appears.
   *
   * Plan usage is paid for upstream and never deducted from a relay balance, so
   * on that page every credits number is zero — a figure that costs a glance on
   * each bar to learn nothing. Defaults to `false`: on the credits page it is
   * the point of the chart.
   */
  hideCredits?: boolean;
  /** Shorter plot for the plan cards; the usage pages use the full-height chart. */
  compact?: boolean;
}

/**
 * Dependency-free trend chart for the usage series.
 *
 * Styled after the reference usage dashboard: a compact totals + pace header,
 * a slim Y axis with dashed grid lines, gradient bars with tight gaps, and
 * evenly chosen date ticks (all of them for a short window, a sample for a
 * long one). Hover, keyboard focus and tap each reveal the full bucket detail
 * card, so the compact presentation never hides data.
 */
export function UsageBarChart({
  points,
  grain,
  metric,
  metricLabel,
  summary,
  labels,
  paceLabel,
  emptyLabel,
  hideCredits = false,
  compact = false,
}: Props) {
  const [active, setActive] = useState<number | null>(null);
  const locale = useLocale();

  if (points.length === 0) {
    return (
      <p className="py-4 text-center text-xs text-muted-foreground">{emptyLabel}</p>
    );
  }

  const values = points.map((point) => metricValue(point, metric));
  const max = Math.max(1, ...values);

  // Keep the card inside the plot: the first two bars align left, the last two
  // right, everything between stays centred.
  const edge = (index: number): "start" | "center" | "end" => {
    if (index <= 1) return "start";
    if (index >= points.length - 2) return "end";
    return "center";
  };

  const summaryItems = summary
    ? [
        {
          key: "requests",
          label: labels.requests,
          value: formatNumber(summary.requests, locale),
          active: metric === "requests",
        },
        {
          key: "tokens",
          label: labels.tokens,
          value: formatNumber(summary.totalTokens, locale),
          active: metric === "tokens",
        },
        ...(hideCredits
          ? []
          : [
              {
                key: "credits",
                label: labels.credits,
                value: formatCredits(summary.creditsUsed, locale),
                active: metric === "credits",
              },
            ]),
        ...(summary.images > 0
          ? [
              {
                key: "images",
                label: labels.images,
                value: formatNumber(summary.images, locale),
                active: metric === "images",
              },
            ]
          : []),
      ]
    : [];

  const tickCount = compact ? 3 : 5;
  const ticks = Array.from({ length: tickCount }, (_, index) => {
    const fraction = 1 - index / (tickCount - 1);
    return { fraction, label: formatMetric(max * fraction, metric, locale) };
  });

  // Label every bucket for a short window; sample evenly for a long one so
  // ticks never collide.
  const labelIndexes =
    points.length <= 8
      ? points.map((_, index) => index)
      : [...new Set([0, 1, 2, 3, 4].map((step) => Math.round((step * (points.length - 1)) / 4)))];

  const plotHeight = compact ? "h-16 sm:h-20" : "h-32 sm:h-40";
  const axisWidth = compact ? "w-12 sm:w-14" : "w-14 sm:w-16";

  return (
    <div className="space-y-1.5">
      {(summaryItems.length > 0 || paceLabel) && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {summaryItems.length > 0 && (
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              {summaryItems.map((item) => (
                <span
                  key={item.key}
                  className={cn(item.active && "font-semibold text-foreground")}
                >
                  {item.label} <span className="tabular-nums">{item.value}</span>
                </span>
              ))}
            </div>
          )}
          {paceLabel && (
            <span className="tabular-nums text-muted-foreground">{paceLabel}</span>
          )}
        </div>
      )}

      <div className="flex gap-2">
        {/* Y axis: evenly spaced max..0 ticks. */}
        <div
          className={cn(
            "flex shrink-0 flex-col justify-between text-right text-xs leading-none tabular-nums text-muted-foreground",
            plotHeight,
            axisWidth,
          )}
        >
          {ticks.map((tick, index) => (
            <span key={index} className="truncate" title={tick.label}>
              {tick.label}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div
            className={cn(
              "relative flex items-end border-b border-border",
              plotHeight,
              compact ? "gap-px sm:gap-0.5" : "gap-[2px] sm:gap-1",
            )}
          >
            {ticks.slice(1, -1).map((tick, index) => (
              <div
                key={index}
                className="pointer-events-none absolute inset-x-0 border-t border-dashed border-border/60"
                style={{ top: `${(1 - tick.fraction) * 100}%` }}
              />
            ))}
            {points.map((point, index) => {
              const value = metricValue(point, metric);
              const height =
                value > 0 ? Math.max(compact ? 3 : 2, Math.round((value / max) * 100)) : 0;
              const bucket = bucketLabel(point.bucket, grain);
              const detailParts = [
                ...(hideCredits
                  ? []
                  : [`${labels.credits} ${formatCredits(point.creditsUsed, locale)}`]),
                `${labels.tokens} ${formatNumber(point.totalTokens, locale)}`,
                `${labels.requests} ${formatNumber(point.requests, locale)}`,
                ...(point.images > 0
                  ? [`${labels.images} ${formatNumber(point.images, locale)}`]
                  : []),
              ];
              const detail = `${bucket} · ${detailParts.join(" · ")}`;
              const isActive = active === index;
              const align = edge(index);
              return (
                <div
                  key={point.bucket}
                  className="group relative flex h-full flex-1 flex-col justify-end outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  tabIndex={0}
                  aria-label={detail}
                  aria-pressed={isActive}
                  title={detail}
                  onClick={() =>
                    setActive((prev) => (prev === index ? null : index))
                  }
                >
                  <div
                    className={cn(
                      "w-full rounded-t-[3px] bg-gradient-to-t from-primary/60 to-primary transition-[filter] group-hover:brightness-110 group-focus:brightness-110",
                      isActive && "brightness-110 ring-2 ring-ring ring-offset-1",
                    )}
                    style={{ height: `${height}%` }}
                  />
                  <div
                    className={cn(
                      "pointer-events-none absolute bottom-full z-20 mb-1 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs leading-tight text-popover-foreground shadow-md",
                      align === "start" && "left-0",
                      align === "center" && "left-1/2 -translate-x-1/2",
                      align === "end" && "right-0",
                      isActive ? "block" : "hidden group-hover:block group-focus:block",
                    )}
                  >
                    <div className="font-medium">{bucket}</div>
                    <div className="font-semibold text-primary">
                      {metricLabel} {formatMetric(value, metric, locale)}
                    </div>
                    <div className="text-muted-foreground">
                      {!hideCredits && (
                        <>
                          {labels.credits} {formatCredits(point.creditsUsed, locale)} ·{" "}
                        </>
                      )}
                      {labels.tokens} {formatNumber(point.totalTokens, locale)} ·{" "}
                      {labels.requests} {formatNumber(point.requests, locale)}
                      {point.images > 0 &&
                        ` · ${labels.images} ${formatNumber(point.images, locale)}`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="relative mt-1 h-4 text-xs leading-none text-muted-foreground">
            {points.length <= 8 ? (
              <div
                className="grid"
                style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}
              >
                {points.map((point) => (
                  <span key={point.bucket} className="truncate text-center tabular-nums">
                    {bucketLabel(point.bucket, grain)}
                  </span>
                ))}
              </div>
            ) : (
              labelIndexes.map((index) => {
                const position = ((index + 0.5) / points.length) * 100;
                const first = index === labelIndexes[0];
                const last = index === labelIndexes[labelIndexes.length - 1];
                return (
                  <span
                    key={index}
                    className={cn(
                      "absolute top-0 tabular-nums",
                      first && "translate-x-0",
                      last && "-translate-x-full",
                      !first && !last && "-translate-x-1/2",
                    )}
                    style={{ left: `${position}%` }}
                  >
                    {bucketLabel(points[index].bucket, grain)}
                  </span>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
