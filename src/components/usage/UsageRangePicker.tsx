import Link from "next/link";
import { cn } from "@/lib/utils";
import type { UsageRangeKey } from "@/lib/usage/report";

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

  // 24px, not 32: the box below adds two pixels of padding and a border, and
  // 24 + 4 + 2 is the 30px row the tab links already occupy — lifted to the
  // card's 32px by `min-h-8` below.
  const dateInputClass =
    "h-6 rounded-md border border-input bg-background px-1.5 text-xs text-foreground";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">{labels.label}</span>
        <div className="inline-flex min-h-8 flex-wrap items-center rounded-md border border-border p-0.5">
          {PRESETS.map((preset) => (
            <Link
              key={preset.value}
              href={hrefFor(preset.value)}
              aria-current={active === preset.value ? "true" : undefined}
              className={cn(
                "rounded px-2.5 py-1 text-xs transition-colors",
                active === preset.value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {labels[preset.labelKey]}
            </Link>
          ))}
        </div>
      </div>

      <form
        method="get"
        action={basePath}
        /*
         * Same box as the preset tabs beside it: one border, two pixels of
         * padding, a 24px row. With `min-h-8` both reach the 32px the select
         * and the apply buttons use, so the custom range stands on the same
         * line instead of 16px taller than everything next to it.
         */
        className={cn(
          "flex min-h-8 flex-wrap items-center gap-1.5 rounded-md border p-0.5",
          active === "custom"
            ? "border-primary/40 bg-primary/5"
            : "border-border",
        )}
      >
        {Object.entries(params).map(([key, value]) =>
          value && key !== "from" && key !== "to" && key !== "range" ? (
            <input key={key} type="hidden" name={key} value={value} />
          ) : null,
        )}
        <input type="hidden" name="range" value="custom" />
        <span className="text-xs text-muted-foreground">{labels.custom}</span>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {labels.from}
          <input
            type="date"
            name="from"
            defaultValue={from ?? ""}
            max={to}
            className={dateInputClass}
          />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {labels.to}
          <input
            type="date"
            name="to"
            defaultValue={to ?? ""}
            min={from}
            className={dateInputClass}
          />
        </label>
        <button
          type="submit"
          className="h-6 rounded-md bg-secondary px-2.5 text-xs font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
        >
          {labels.apply}
        </button>
      </form>
    </div>
  );
}
