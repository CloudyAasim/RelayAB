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
 * Dependency-free bar chart for the usage series.
 *
 * - A numeric Y axis (max / mid / 0) plus a mid gridline gives a scale at a
 *   glance, so the bar heights are readable without hovering.
 * - Each bar reveals a detail card on hover, keyboard focus, and — because a
 *   phone has neither a hover nor a focus ring to aim — **on tap**. A tapped
 *   bar stays open until it is tapped again, so the numbers can be read without
 *   a finger held on the screen.
 * - The detail card flips to the bar's edge near the ends of the axis; centred
 *   on the first or last bar it would hang off the chart and be clipped.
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
      <p className="py-8 text-center text-sm text-muted-foreground">{emptyLabel}</p>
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

  return (
    <div>
      {summary && (
        <div className="mb-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className={cn(metric === "requests" && "font-semibold text-foreground")}>
            {labels.requests}{" "}
            <span className="tabular-nums">{formatNumber(summary.requests, locale)}</span>
          </span>
          <span className={cn(metric === "tokens" && "font-semibold text-foreground")}>
            {labels.tokens}{" "}
            <span className="tabular-nums">{formatNumber(summary.totalTokens, locale)}</span>
          </span>
          {!hideCredits && (
            <span className={cn(metric === "credits" && "font-semibold text-foreground")}>
              {labels.credits}{" "}
              <span className="tabular-nums">
                {formatCredits(summary.creditsUsed, locale)}
              </span>
            </span>
          )}
          {summary.images > 0 && (
            <span className={cn(metric === "images" && "font-semibold text-foreground")}>
              {labels.images}{" "}
              <span className="tabular-nums">{formatNumber(summary.images, locale)}</span>
            </span>
          )}
        </div>
      )}

      {/*
        The pace, in one line.

        The bars say "how much in each bucket"; this says "how fast it is
        going" — the same reading a transfer notification gives you while the
        file is still moving. Two numbers, because one is not enough: the
        average is the pace, the peak is the worst bucket you will have.
      */}
      <p className="mb-1.5 text-xs text-muted-foreground">
        <span className="tabular-nums">{paceLabel}</span>
      </p>

      <div className="flex gap-2">
        {/* Y axis: max / mid / 0 */}
        <div className="flex h-28 w-16 shrink-0 flex-col justify-between text-right text-xs tabular-nums text-muted-foreground sm:h-36 sm:w-20">
          <span>{formatMetric(max, metric, locale)}</span>
          <span>{formatMetric(max / 2, metric, locale)}</span>
          <span>0</span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="relative flex h-28 items-end gap-[2px] border-b border-border sm:h-36">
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
                      "w-full rounded-t-sm bg-primary transition-[filter] group-hover:brightness-110 group-focus:brightness-110",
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
          <div className="relative mt-1 flex justify-between text-xs text-muted-foreground">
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
