"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useT } from "@/components/i18n/I18nProvider";
import {
  bucketLabel,
  formatUsageMetric,
  metricValue,
  type UsageGrain,
  type UsageMetric,
  type UsageSeriesPoint,
} from "@/lib/usage/report";
import { cn } from "@/lib/utils";

interface Props {
  points: UsageSeriesPoint[];
  grain: UsageGrain;
  metric: UsageMetric;
  metricLabel: string;
}

const CELL_LEVELS = ["bg-muted", "bg-primary/25", "bg-primary/50", "bg-primary/75", "bg-primary"];

/** Cell size and gap in px; mirrored by the Tailwind classes on each cell. */
const CELL = 14;
const GAP = 4;
const STEP = CELL + GAP;
const DEFAULT_WEEKS = 12;

const MONTH_SHORT_EN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function levelClass(value: number, max: number): string {
  if (value <= 0 || max <= 0) return CELL_LEVELS[0];
  const ratio = value / max;
  if (ratio <= 0.25) return CELL_LEVELS[1];
  if (ratio <= 0.5) return CELL_LEVELS[2];
  if (ratio <= 0.75) return CELL_LEVELS[3];
  return CELL_LEVELS[4];
}

/** Days since the epoch for a `YYYY-MM-DD` bucket, in UTC so DST cannot shift a cell. */
function dayNumber(bucket: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(bucket);
  if (!match) return null;
  return Math.floor(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000,
  );
}

function monthDay(day: number): string {
  const date = new Date(day * 86_400_000);
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `${month}-${dd}`;
}

/** At most 26 weeks are loaded; the container then shows as many as fit. */
const MAX_WEEKS = 26;

type Cell = { day: number; value: number | null };

/**
 * Which month a week column belongs to, for the month header.
 *
 * A column is labelled with the month that starts inside it if there is one,
 * otherwise with the month of its first in-range day — the same rule a monthly
 * calendar strip uses, so the label sits over the week the month begins in.
 */
function weekMonth(week: Cell[]): number {
  const firstOfMonth = week.find(
    (cell) => new Date(cell.day * 86_400_000).getUTCDate() === 1,
  );
  const firstReal = week.find((cell) => cell.value !== null) ?? week[0];
  return new Date((firstOfMonth ?? firstReal).day * 86_400_000).getUTCMonth();
}

/**
 * Calendar-style activity heatmap beside the trend chart.
 *
 * Daily buckets become weekday rows (Mon..Sun) by week column, GitHub-style
 * with the theme's primary tint and a month header above the columns; hourly
 * buckets become a 12×2 strip of hours.
 *
 * The number of visible weeks is measured from the container width, counted
 * backwards from the newest week: whatever fits is shown, whole columns only,
 * and older weeks are left out rather than clipped mid-cell or scrolled.
 */
export function UsageHeatmap({
  points,
  grain,
  metric,
  metricLabel,
}: Props) {
  const locale = useLocale();
  const t = useT();
  const values = points.map((point) => metricValue(point, metric));
  const max = Math.max(0, ...values);
  const total = values.reduce((sum, value) => sum + value, 0);
  const peak = max;
  const active = values.filter((value) => value > 0).length;

  const measureRef = useRef<HTMLDivElement | null>(null);
  const [visibleCount, setVisibleCount] = useState(DEFAULT_WEEKS);

  // Measure the column area so the grid always ends on a whole week column.
  useEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    const update = () => {
      const width = el.clientWidth;
      if (width <= 0) return;
      const fit = Math.max(1, Math.floor((width + GAP) / STEP));
      setVisibleCount((prev) => (prev === fit ? prev : fit));
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [grain]);

  const dayValues = new Map<number, number>();
  if (grain === "day") {
    for (const point of points) {
      const day = dayNumber(point.bucket);
      if (day !== null) dayValues.set(day, metricValue(point, metric));
    }
  }
  const days = [...dayValues.keys()];
  const weekdayLabels =
    locale === "zh-CN"
      ? ["一", "二", "三", "四", "五", "六", "日"]
      : ["M", "T", "W", "T", "F", "S", "S"];

  let weeks: Cell[][] = [];
  if (grain === "day" && days.length > 0) {
    const minDay = Math.min(...days);
    const maxDay = Math.max(...days);
    const start = Math.max(minDay, maxDay - MAX_WEEKS * 7 + 1);
    const alignedStart = start - ((new Date(start * 86_400_000).getUTCDay() + 6) % 7);
    const weekCount = Math.ceil((maxDay - alignedStart + 1) / 7);
    weeks = Array.from({ length: weekCount }, (_, w) =>
      Array.from({ length: 7 }, (_, d) => {
        const day = alignedStart + w * 7 + d;
        if (day < minDay || day > maxDay) return { day, value: null };
        return { day, value: dayValues.get(day) ?? 0 };
      }),
    );
  }

  const visibleWeeks = weeks.slice(-Math.max(1, visibleCount));
  const monthFormat = (month: number) =>
    locale === "zh-CN" ? `${month + 1}月` : MONTH_SHORT_EN[month];
  const monthLabels: Array<{ index: number; label: string }> = [];
  let lastMonth = -1;
  visibleWeeks.forEach((week, index) => {
    const month = weekMonth(week);
    if (month !== lastMonth) {
      monthLabels.push({ index, label: monthFormat(month) });
      lastMonth = month;
    }
  });
  const gridWidth = Math.max(0, visibleWeeks.length * STEP - GAP);
  const maxLabelLeft = Math.max(0, gridWidth - 28);

  const first = points[0];
  const last = points[points.length - 1];
  const range =
    first && last ? `${bucketLabel(first.bucket, grain)} – ${bucketLabel(last.bucket, grain)}` : "";

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-0.5">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold tracking-tight text-foreground">
            {t("usage.heat.title")}
          </h3>
        </div>
        {range && (
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{range}</span>
        )}
      </div>

      <div className="mt-2 min-w-0">
        {grain === "day" && visibleWeeks.length > 0 ? (
          <div className="flex gap-1.5">
            <div className="flex flex-col">
              {/* Spacer matching the month header row above the cells. */}
              <span className="mb-1 h-4" aria-hidden />
              <div className="grid grid-rows-7 gap-1 text-xs leading-none text-muted-foreground">
                {weekdayLabels.map((label, index) => (
                  <span
                    key={index}
                    className="flex h-3.5 w-3.5 items-center justify-center"
                  >
                    {label}
                  </span>
                ))}
              </div>
            </div>
            <div ref={measureRef} className="min-w-0 flex-1">
              <div className="relative mb-1 h-4 text-xs leading-none text-muted-foreground">
                {monthLabels.map((item) => (
                  <span
                    key={item.index}
                    className="absolute top-0 whitespace-nowrap"
                    style={{
                      left: `${Math.min(item.index * STEP, maxLabelLeft)}px`,
                    }}
                  >
                    {item.label}
                  </span>
                ))}
              </div>
              <div className="flex justify-end gap-1">
                {visibleWeeks.map((week, wi) => (
                  <div key={wi} className="flex flex-col gap-1">
                    {week.map((cell) => (
                      <span
                        key={cell.day}
                        title={
                          cell.value === null
                            ? undefined
                            : `${monthDay(cell.day)} · ${metricLabel} ${formatUsageMetric(cell.value, metric, locale)}`
                        }
                        aria-label={
                          cell.value === null
                            ? undefined
                            : `${monthDay(cell.day)} ${metricLabel} ${formatUsageMetric(cell.value, metric, locale)}`
                        }
                        className={cn(
                          "h-3.5 w-3.5 rounded-[3px]",
                          cell.value === null ? "bg-transparent" : levelClass(cell.value, max),
                        )}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-12 gap-1">
            {points.map((point) => {
              const value = metricValue(point, metric);
              const label = bucketLabel(point.bucket, grain);
              const detail = `${label} · ${metricLabel} ${formatUsageMetric(value, metric, locale)}`;
              return (
                <span
                  key={point.bucket}
                  title={detail}
                  aria-label={detail}
                  className={cn("h-5 rounded-[3px]", levelClass(value, max))}
                />
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5 text-xs text-muted-foreground">
        <span>{t("usage.heat.less")}</span>
        {CELL_LEVELS.map((cellClass, index) => (
          <span key={index} className={cn("h-2.5 w-2.5 rounded-[2px]", cellClass)} aria-hidden />
        ))}
        <span>{t("usage.heat.more")}</span>
      </div>
      <dl className="mt-1.5 grid grid-cols-3 gap-2 sm:gap-3">
        <div className="flex min-w-0 flex-col">
          <dt className="order-2 mt-0.5 text-xs text-muted-foreground">
            {t("usage.heat.total", { metric: metricLabel })}
          </dt>
          <dd className="order-1 truncate text-base font-semibold tabular-nums text-foreground sm:text-lg">
            {formatUsageMetric(total, metric, locale)}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col">
          <dt className="order-2 mt-0.5 text-xs text-muted-foreground">
            {t(grain === "hour" ? "usage.heat.peakHour" : "usage.heat.peakDay")}
          </dt>
          <dd className="order-1 truncate text-base font-semibold tabular-nums text-foreground sm:text-lg">
            {formatUsageMetric(peak, metric, locale)}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col">
          <dt className="order-2 mt-0.5 text-xs text-muted-foreground">
            {t(grain === "hour" ? "usage.heat.activeHours" : "usage.heat.activeDays")}
          </dt>
          <dd className="order-1 truncate text-base font-semibold tabular-nums text-foreground sm:text-lg">
            {active}
          </dd>
        </div>
      </dl>
    </div>
  );
}
