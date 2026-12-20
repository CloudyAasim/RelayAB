"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Collapsible filter card, folded by default on every screen size.
 *
 * Four labelled rows of controls push the usage numbers off the fold, so the
 * controls sit behind one row that names the active slice and open on click.
 */
export function UsageFilterToggle({
  label,
  summary,
  children,
}: {
  label: string;
  /** The active scope / range / metric / group, shown while folded. */
  summary: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-left transition-colors hover:bg-muted/60"
      >
        <SlidersHorizontal className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="shrink-0 text-sm font-medium text-foreground">{label}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={summary}>
          {summary}
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      <div id={panelId} className={cn("mt-2", open ? "block" : "hidden")}>
        {children}
      </div>
    </div>
  );
}
