import { translate, type Locale } from "@/lib/i18n/dict";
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
  locale: Locale;
  /** Fewer week columns for the plan cards, where the column is narrower. */
  compact?: boolean;
}

const CELL_LEVELS = ["bg-muted", "bg-primary/25", "bg-primary/50", "bg-primary/75", "bg-primary"];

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

/** At most 26 weeks are drawn; older cells are dropped from the picture, not the totals. */
const MAX_WEEKS = 26;

/**
 * Calendar-style activity heatmap beside the trend chart.
 *
 * Daily buckets become weekday rows (Mon..Sun) by week column, GitHub-style
 * with the theme's primary tint; hourly buckets become a 12×2 strip of hours.
 * The three figures underneath (total, peak, active buckets) always cover the
 * full selected range, even when the picture is capped at the latest 26 weeks.
 */
export function UsageHeatmap({
  points,
  grain,
  metric,
  metricLabel,
  locale,
  compact = false,
}: Props) {
  const values = points.map((point) => metricValue(point, metric));
  const max = Math.max(0, ...values);
  const total = values.reduce((sum, value) => sum + value, 0);
  const peak = max;
  const active = values.filter((value) => value > 0).length;
  const unit = translate(
    locale,
    grain === "hour" ? "usage.chart.grainHour" : "usage.chart.grainDay",
  );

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

  let weeks: Array<Array<{ day: number; value: number | null }>> = [];
  if (grain === "day" && days.length > 0) {
    const minDay = Math.min(...days);
    const maxDay = Math.max(...days);
    const maxWeeks = compact ? 13 : MAX_WEEKS;
    const start = Math.max(minDay, maxDay - maxWeeks * 7 + 1);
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

  const first = points[0];
  const last = points[points.length - 1];
  const range =
    first && last ? `${bucketLabel(first.bucket, grain)} – ${bucketLabel(last.bucket, grain)}` : "";

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-0.5">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold tracking-tight text-foreground">
            {translate(locale, "usage.heat.title")}
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {translate(locale, "usage.heat.subtitle", { unit })}
          </p>
        </div>
        {range && (
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{range}</span>
        )}
      </div>

      <div className="mt-3 min-w-0">
        {grain === "day" && weeks.length > 0 ? (
          <div className="flex gap-1.5">
            <div className="grid grid-rows-7 gap-1.5 text-xs leading-none text-muted-foreground sm:gap-1">
              {weekdayLabels.map((label, index) => (
                <span
                  key={index}
                  className="flex h-3.5 w-3.5 items-center justify-center sm:h-3 sm:w-3"
                >
                  {label}
                </span>
              ))}
            </div>
            {/*
              Reversed columns + row-reverse: visually still oldest→newest, but
              the scroll origin sits at the right edge, so a phone shows the
              latest weeks instead of the oldest ones on first paint.
            */}
            <div className="min-w-0 flex-1 overflow-x-auto scrollbar-none">
              <div className="flex flex-row-reverse justify-end gap-1.5 sm:gap-1">
                {[...weeks].reverse().map((week, wi) => (
                  <div key={wi} className="flex flex-col gap-1.5 sm:gap-1">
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
                          "h-3.5 w-3.5 rounded-[3px] sm:h-3 sm:w-3",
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

      {/* Caption and legend share one row: stacking them left a band of empty
          space on a phone, where the week grid is only a few columns wide. */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <p className="text-xs text-muted-foreground">
          {translate(locale, "usage.heat.caption", { unit, metric: metricLabel })}
        </p>
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span>{translate(locale, "usage.heat.less")}</span>
          {CELL_LEVELS.map((cellClass, index) => (
            <span key={index} className={cn("h-2.5 w-2.5 rounded-[2px]", cellClass)} aria-hidden />
          ))}
          <span>{translate(locale, "usage.heat.more")}</span>
        </div>
      </div>
      <dl className="mt-1.5 grid grid-cols-3 gap-2 sm:gap-3">
        <div className="flex min-w-0 flex-col">
          <dt className="order-2 mt-0.5 text-xs text-muted-foreground">
            {translate(locale, "usage.heat.total", { metric: metricLabel })}
          </dt>
          <dd className="order-1 truncate text-base font-semibold tabular-nums text-foreground sm:text-lg">
            {formatUsageMetric(total, metric, locale)}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col">
          <dt className="order-2 mt-0.5 text-xs text-muted-foreground">
            {translate(locale, grain === "hour" ? "usage.heat.peakHour" : "usage.heat.peakDay")}
          </dt>
          <dd className="order-1 truncate text-base font-semibold tabular-nums text-foreground sm:text-lg">
            {formatUsageMetric(peak, metric, locale)}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col">
          <dt className="order-2 mt-0.5 text-xs text-muted-foreground">
            {translate(locale, grain === "hour" ? "usage.heat.activeHours" : "usage.heat.activeDays")}
          </dt>
          <dd className="order-1 truncate text-base font-semibold tabular-nums text-foreground sm:text-lg">
            {active}
          </dd>
        </div>
      </dl>
    </div>
  );
}
