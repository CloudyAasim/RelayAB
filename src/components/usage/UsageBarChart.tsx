"use client";

import { useEffect, useRef, useState } from "react";
import {
  bucketLabel,
  formatUsageMetric,
  metricValue,
  type UsageGrain,
  type UsageMetric,
  type UsageSeriesPoint,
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
  labels,
  paceLabel,
  emptyLabel,
  hideCredits = false,
  compact = false,
}: Props) {
  const [active, setActive] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const locale = useLocale();
  const shownIndex = active ?? hover;

  // A tapped bar keeps its detail card open; tapping anywhere else (or Escape)
  // dismisses it so the card never blocks the chart on a phone.
  useEffect(() => {
    if (active === null) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setActive(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActive(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [active]);

  if (points.length === 0) {
    return (
      <p className="py-4 text-center text-xs text-muted-foreground">{emptyLabel}</p>
    );
  }

  const values = points.map((point) => metricValue(point, metric));
  const max = Math.max(1, ...values);

  // Anchor the (auto-width) detail card to the hovered bar's centre, and only
  // fall back to the plot's edges when that bar is too close to them. A fixed
  // left/centre/right split by thirds made every bar in the left third show
  // its card at the far left of the plot instead of over the bar.
  const tooltipAnchor = (index: number): { align: "start" | "center" | "end"; left?: string } => {
    const center = ((index + 0.5) / points.length) * 100;
    if (center <= 15) return { align: "start" };
    if (center >= 85) return { align: "end" };
    return { align: "center", left: `${center}%` };
  };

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

  // A minimum height (taller on phones so bars stay tappable) rather than a
  // fixed one: the chart fills its grid row so it ends level with the heatmap
  // beside it instead of leaving a blank block under the axis. Bars always fit
  // the available width — no inner scrollbars on a phone.
  const plotHeight = compact ? "min-h-20" : "min-h-36 sm:min-h-40";
  const axisWidth = compact ? "w-9 sm:w-14" : "w-10 sm:w-16";

  return (
    <div ref={rootRef} className="flex h-full min-h-0 flex-1 flex-col gap-1.5">
      {paceLabel && (
        <p className="shrink-0 text-xs tabular-nums text-muted-foreground">{paceLabel}</p>
      )}

      <div className="flex min-h-0 flex-1 gap-2">
        {/* Y axis: evenly spaced max..0 ticks. `mb-5` cancels the x-axis row
            below the plot so both sides of the axis span the plot itself. */}
        <div
          className={cn(
            "mb-5 flex shrink-0 flex-col justify-between text-right text-xs leading-none tabular-nums text-muted-foreground",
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

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            className={cn(
              "relative flex min-h-0 flex-1 items-end border-b border-border",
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
              return (
                <div
                  key={point.bucket}
                  className="group relative flex h-full flex-1 flex-col justify-end outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  tabIndex={0}
                  aria-label={detail}
                  aria-pressed={isActive}
                  onMouseEnter={() => setHover(index)}
                  onMouseLeave={() => setHover((current) => (current === index ? null : current))}
                  onFocus={() => setHover(index)}
                  onBlur={() => setHover((current) => (current === index ? null : current))}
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
                </div>
              );
            })}
            {shownIndex !== null && (() => {
              const anchor = tooltipAnchor(shownIndex);
              return (
                <div
                  className={cn(
                    "pointer-events-none absolute top-1 z-20 w-max max-w-full rounded-md border border-border bg-popover px-2 py-1 text-xs leading-tight text-popover-foreground shadow-md",
                    anchor.align === "start" && "left-0",
                    anchor.align === "center" && "-translate-x-1/2",
                    anchor.align === "end" && "right-0",
                  )}
                  style={anchor.left ? { left: anchor.left } : undefined}
                >
                  <div className="whitespace-nowrap font-medium">
                    {bucketLabel(points[shownIndex].bucket, grain)}
                  </div>
                  <div className="whitespace-nowrap font-semibold text-primary">
                    {metricLabel}{" "}
                    {formatMetric(
                      metricValue(points[shownIndex], metric),
                      metric,
                      locale,
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
          <div className="relative mt-1 h-4 shrink-0 text-xs leading-none text-muted-foreground">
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
                      "absolute top-0 whitespace-nowrap tabular-nums",
                      first && "translate-x-0",
                      last && "-translate-x-full",
                      !first && !last && "-translate-x-1/2",
                      // Five samples collide on a phone; keep the first,
                      // middle and last and reveal the rest from `sm` up.
                      !first &&
                        !last &&
                        index !== labelIndexes[Math.floor(labelIndexes.length / 2)] &&
                        "hidden sm:inline",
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
