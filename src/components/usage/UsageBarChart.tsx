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
}

/**
 * Dependency-free, compact bar chart for the usage series.
 *
 * Redesigned for density: totals and pace share one line above the plot, the
 * plot itself is 64–80px tall (was 112–144px), and the Y axis is a slim label
 * column instead of a 80px gutter. Hover / focus / tap still reveal the full
 * bucket detail card, so nothing was dropped from the data — only from the
 * vertical space.
 *
 * - The Y axis carries max / mid / 0 and a mid gridline, so bar heights stay
 *   readable at a glance.
 * - Each bar reveals its detail card on hover, keyboard focus, and tap (a
 *   phone has neither hover nor a focus ring to aim); a tapped bar stays open
 *   until tapped again.
 * - The card aligns to the bar's edge near the ends of the axis so it is never
 *   clipped.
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
  const midIndex = points.length >= 3 ? Math.floor((points.length - 1) / 2) : -1;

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

  return (
    <div className="space-y-1">
      {(summary || paceLabel) && (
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

      <div className="flex gap-1.5">
        {/* Slim Y axis: max / mid / 0. */}
        <div className="flex h-16 w-12 shrink-0 flex-col justify-between text-right text-xs leading-none tabular-nums text-muted-foreground sm:h-20 sm:w-14">
          <span className="truncate" title={formatMetric(max, metric, locale)}>
            {formatMetric(max, metric, locale)}
          </span>
          <span className="truncate text-muted-foreground/70" title={formatMetric(max / 2, metric, locale)}>
            {formatMetric(max / 2, metric, locale)}
          </span>
          <span>0</span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="relative flex h-16 items-end gap-px border-b border-border sm:h-20 sm:gap-0.5">
            <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-border/40" />
            {points.map((point, index) => {
              const value = metricValue(point, metric);
              const height =
                value > 0 ? Math.max(3, Math.round((value / max) * 100)) : 0;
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
                      "w-full rounded-t-[2px] bg-primary/85 transition-[filter,background-color] group-hover:bg-primary group-focus:bg-primary",
                      isActive && "bg-primary brightness-110 ring-1 ring-ring",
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
          <div className="relative mt-0.5 flex justify-between text-xs leading-none text-muted-foreground">
            <span>{bucketLabel(points[0].bucket, grain)}</span>
            {midIndex >= 0 && (
              <span className="absolute left-1/2 -translate-x-1/2">
                {bucketLabel(points[midIndex].bucket, grain)}
              </span>
            )}
            {points.length > 1 && (
              <span>{bucketLabel(points[points.length - 1].bucket, grain)}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
