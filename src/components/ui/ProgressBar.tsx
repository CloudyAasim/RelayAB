import { cn } from "@/lib/utils";

/**
 * A determinate bar, drawn the way the reference sheet draws one: an 8px track
 * cut from the muted surface, a fill carrying two gradient stops, and the same
 * 10px radius (`rounded-lg`, which is `--radius`) on both ends.
 *
 * Track and fill are separate elements because `tailwind-merge` puts every
 * `bg-*` utility in one group: on a single element the fill's gradient would
 * replace `bg-muted` and the unfilled part of the bar would disappear.
 *
 * Decorative by default. Every bar in the product sits beside the same number
 * as text, so announcing it again is noise; pass `label` only where the bar is
 * the sole statement of the value.
 */
export type ProgressTone = "primary" | "warn" | "danger";

const TONE: Record<ProgressTone, string> = {
  primary: "bg-[linear-gradient(90deg,var(--bar-from),var(--bar-to))]",
  warn: "bg-[linear-gradient(90deg,var(--bar-warn-from),var(--bar-warn-to))]",
  danger: "bg-[linear-gradient(90deg,var(--bar-danger-from),var(--bar-danger-to))]",
};

interface Props {
  /** 0–100. Clamped: a caller's arithmetic must not push the fill past the track. */
  pct: number;
  tone?: ProgressTone;
  /** Accessible name. Omit when the value is already printed next to the bar. */
  label?: string;
  className?: string;
}

export function ProgressBar({ pct, tone = "primary", label, className }: Props) {
  const width = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
  return (
    <span
      {...(label
        ? {
            role: "progressbar",
            "aria-valuemin": 0,
            "aria-valuemax": 100,
            "aria-valuenow": Math.round(width),
            "aria-label": label,
          }
        : { "aria-hidden": true })}
      className={cn("block h-2 overflow-hidden rounded-lg bg-muted", className)}
    >
      <span
        className={cn(
          "block h-full rounded-lg transition-[width] duration-300 ease-out motion-reduce:transition-none",
          TONE[tone],
        )}
        style={{ width: `${width}%` }}
      />
    </span>
  );
}
