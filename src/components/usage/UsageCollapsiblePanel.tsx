"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A compact card whose body folds away by default.
 *
 * Used for the usage breakdown, which is a detail view rather than the first
 * thing a reader opens the page for.
 */
export function UsageCollapsiblePanel({
  title,
  meta,
  defaultOpen = false,
  children,
}: {
  title: string;
  meta?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="rounded-lg border border-border bg-card text-card-foreground shadow-paper">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className="flex w-full items-center gap-2 px-2.5 py-2 text-left transition-colors hover:bg-muted/40 sm:px-3"
      >
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
            !open && "-rotate-90",
          )}
          aria-hidden
        />
        <span className="text-sm font-semibold text-foreground">{title}</span>
        {meta != null && (
          <span className="ml-auto shrink-0 text-xs text-muted-foreground">{meta}</span>
        )}
      </button>
      {open && (
        <div id={id} className="border-t border-border p-2.5 sm:p-3">
          {children}
        </div>
      )}
    </div>
  );
}
