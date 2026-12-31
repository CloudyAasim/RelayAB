import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Shared metrics for the filter card on /admin/usage and /dashboard.
 *
 * Every number here is chosen so one row of controls lines up on a single
 * 32px baseline. Tailwind's preflight makes `box-sizing: border-box`, so a
 * `min-h-8` box is 32px *including* its border: `4 + 24 + 4 = 32`.
 * The 4px inset is on the 4px grid and fills the 32px line with a 24px chip on
 * `sm`, so the track and the controls beside it share one baseline.
 */
export const filterBox =
  "inline-flex min-h-11 max-w-full flex-wrap items-center gap-0.5 rounded-lg bg-muted p-1 sm:min-h-8";

/** A chip inside `filterBox`: 44px on phones, 24px tall on `sm` so the 4px inset fills out 32px. */
export function filterPill(active: boolean) {
  return cn(
    "inline-flex h-11 items-center justify-center whitespace-nowrap rounded-md px-3 text-xs transition-colors sm:h-6 sm:px-2.5",
    active
      ? "bg-card font-medium text-foreground shadow-sm"
      : "text-muted-foreground hover:text-foreground",
  );
}

/** Standalone control standing next to a box, at the box's own height. */
export const filterSelect =
  "h-11 min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-xs text-foreground sm:h-8 sm:max-w-[16rem]";

export const filterButton =
  "h-11 shrink-0 rounded-md bg-secondary px-3 text-xs font-medium text-secondary-foreground transition-colors hover:bg-secondary/80 sm:h-8";

/** Inside a box: 44px on phones, 24px from `sm` up. */
export const filterDateInput =
  "h-11 min-w-0 flex-1 rounded-md border border-input bg-background px-1.5 text-xs text-foreground sm:h-6 sm:flex-none";

/** Inside a box, next to `filterDateInput`. */
export const filterBoxButton =
  "inline-flex h-11 shrink-0 items-center rounded-md bg-secondary px-2.5 text-xs font-medium text-secondary-foreground transition-colors hover:bg-secondary/80 sm:h-6";

/**
 * One labelled row of the filter card. The label column is fixed on wide
 * screens so the four rows share a left edge and the controls start at the
 * same x — the thing that made the old single wrapping strip look ragged.
 * Below `sm` the label sits above its controls, where a column would eat too
 * much of the width.
 */
export function UsageFilterField({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="flex w-full min-w-0 flex-col items-stretch gap-1 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2">
      {label ? (
        <span className="shrink-0 text-xs font-medium text-muted-foreground">{label}</span>
      ) : null}
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">{children}</div>
    </div>
  );
}

/** A bordered group of chips (segmented control). */
export function UsageSegmentGroup({ children }: { children: ReactNode }) {
  return <div className={filterBox}>{children}</div>;
}

export function UsageSegment({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      aria-current={active ? "true" : undefined}
      className={filterPill(active)}
    >
      {children}
    </Link>
  );
}

/**
 * "恢复默认视图" used to be a bare text link trailing the wrapped controls,
 * with a hit area the height of one line. Giving it the same 32px box as the
 * selects keeps it aligned with the rows and clickable.
 */
export function UsageFilterReset({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      className="inline-flex h-11 shrink-0 items-center rounded-md px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:h-8 sm:px-2"
    >
      {label}
    </a>
  );
}
