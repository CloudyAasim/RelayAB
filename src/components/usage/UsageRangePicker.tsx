import Link from "next/link";
import { cn } from "@/lib/utils";
import type { UsageRangeKey } from "@/lib/usage/report";
import {
  UsageFilterField,
  UsageSegment,
  UsageSegmentGroup,
  filterBoxButton,
  filterDateInput,
} from "@/components/usage/UsageFilterControls";

interface Props {
  basePath: string;
  /** Other query params to preserve (metric, group, scope, keyId, model…). */
  params: Record<string, string | undefined>;
  active: UsageRangeKey;
  /** Custom-range bounds, echoed back into the date inputs. */
  from?: string;
  to?: string;
  labels: {
    label: string;
    today: string;
    d7: string;
    d30: string;
    d90: string;
    all: string;
    custom: string;
    from: string;
    to: string;
    apply: string;
  };
}

const PRESETS: Array<{ value: Exclude<UsageRangeKey, "custom">; labelKey: "today" | "d7" | "d30" | "d90" | "all" }> = [
  { value: "today", labelKey: "today" },
  { value: "7d", labelKey: "d7" },
  { value: "30d", labelKey: "d30" },
  { value: "90d", labelKey: "d90" },
  { value: "all", labelKey: "all" },
];

/**
 * "时间范围" control.
 *
 * Presets are plain links (prefetchable, shareable); the custom range is a GET
 * form with two date inputs, so a specific window is a URL too and needs no
 * client JS. Picking a preset clears `from`/`to`, otherwise `resolveRange`
 * would see them and treat the request as a custom window.
 */
export function UsageRangePicker({
  basePath,
  params,
  active,
  from,
  to,
  labels,
}: Props) {
  const hrefFor = (value: string) => {
    const query = new URLSearchParams();
    for (const [key, val] of Object.entries({
      ...params,
      range: value,
      from: undefined,
      to: undefined,
    })) {
      if (val) query.set(key, val);
    }
    const qs = query.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  return (
    <UsageFilterField label={labels.label}>
      <UsageSegmentGroup>
        {PRESETS.map((preset) => (
          <UsageSegment
            key={preset.value}
            href={hrefFor(preset.value)}
            active={active === preset.value}
          >
            {labels[preset.labelKey]}
          </UsageSegment>
        ))}
      </UsageSegmentGroup>

      {/*
       * The custom window is its own box, at the same 32px as the presets
       * beside it: `1 + 3 + 24 + 3 + 1`. The "自定义" chip inside it carries the
       * active state as a filled chip, the same way a preset does, instead of
       * tinting the whole box — one filled chip means "this is the range in
       * effect", whether it sits in the presets box or this one.
       */}
      <form
        method="get"
        action={basePath}
        className="inline-flex min-h-9 w-full max-w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 rounded-lg bg-muted p-[3px] sm:min-h-8 sm:w-auto"
      >
        {Object.entries(params).map(([key, value]) =>
          value && key !== "from" && key !== "to" && key !== "range" ? (
            <input key={key} type="hidden" name={key} value={value} />
          ) : null,
        )}
        <input type="hidden" name="range" value="custom" />
        <span
          className={cn(
            "inline-flex h-7 items-center whitespace-nowrap rounded-md px-3 text-xs sm:h-6 sm:px-2.5",
            active === "custom" ? "bg-card font-medium text-foreground shadow-sm" : "text-muted-foreground",
          )}
        >
          {labels.custom}
        </span>
        <label className="flex min-w-0 flex-1 items-center justify-between gap-2 whitespace-nowrap text-xs text-muted-foreground sm:flex-none sm:justify-start sm:gap-1">
          {labels.from}
          <input
            type="date"
            name="from"
            defaultValue={from ?? ""}
            max={to}
            className={filterDateInput}
          />
        </label>
        <label className="flex min-w-0 flex-1 items-center justify-between gap-2 whitespace-nowrap text-xs text-muted-foreground sm:flex-none sm:justify-start sm:gap-1">
          {labels.to}
          <input
            type="date"
            name="to"
            defaultValue={to ?? ""}
            min={from}
            className={filterDateInput}
          />
        </label>
        <button type="submit" className={filterBoxButton}>
          {labels.apply}
        </button>
      </form>
    </UsageFilterField>
  );
}