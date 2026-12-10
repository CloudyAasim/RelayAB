import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { cn, exactTitle } from "@/lib/utils";

export interface AccountFigure {
  label: string;
  value: string;
  /** Full-precision figure, shown on hover when `value` is compacted (4.62亿). */
  exact?: string;
  hint?: string;
  icon?: ReactNode;
  tone?: "primary" | "success" | "neutral" | "orange";
}

const toneClass: Record<NonNullable<AccountFigure["tone"]>, string> = {
  primary: "bg-primary/10 text-primary",
  success: "bg-success/10 text-success",
  neutral: "bg-muted text-muted-foreground",
  orange: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400",
};

interface Props {
  figures: AccountFigure[];
  /** Optional usage bar, e.g. remaining vs total quota. */
  progress?: { percent: number; caption: string; exhausted?: boolean };
}

/**
 * Column count has to follow the number of figures.
 *
 * The grid was pinned to `sm:grid-cols-3`; a caller with two figures got a
 * trailing empty third of the card, and one with four pushed the fourth onto a
 * second row at a third the width. Tailwind only sees class names it can read
 * literally, so the counts are a lookup and never a template string.
 */
const COLUMNS: Record<number, string> = {
  1: "sm:grid-cols-1",
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-3",
  4: "sm:grid-cols-2 lg:grid-cols-4",
};

/**
 * Top-of-page account block: balance and lifetime consumption side by side so
 * they are the first thing the eye lands on, merged into a single surface
 * instead of several overlapping cards.
 */
export function UsageAccountSummary({ figures, progress }: Props) {
  return (
    <Card className="mb-4 sm:mb-6">
      <div className={cn("grid gap-4", COLUMNS[figures.length] ?? "sm:grid-cols-2 lg:grid-cols-4")}>
        {figures.map((figure) => (
          <div key={figure.label} className="flex items-start gap-3">
            {figure.icon && (
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-md",
                  toneClass[figure.tone ?? "neutral"],
                )}
              >
                {figure.icon}
              </span>
            )}
            <div className="min-w-0">
              <div className="text-xs uppercase tracking-wider text-muted-foreground">
                {figure.label}
              </div>
              <div
                className="mt-0.5 break-words text-lg font-semibold tracking-tight text-foreground sm:text-xl"
                title={exactTitle(figure.value, figure.exact)}
              >
                {figure.value}
              </div>
              {figure.hint && (
                <div className="mt-0.5 text-xs text-muted-foreground">{figure.hint}</div>
              )}
            </div>
          </div>
        ))}
      </div>

      {progress && (
        <div className="mt-4">
          <ProgressBar
            pct={progress.percent}
            tone={progress.exhausted ? "danger" : "primary"}
            className="w-full"
          />
          <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
            <span>{Math.round(progress.percent)}%</span>
            <span>{progress.caption}</span>
          </div>
        </div>
      )}
    </Card>
  );
}
