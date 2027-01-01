"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface CollapsibleCardProps {
  title: ReactNode;
  /** Shown under the title; keep it to a sentence so the collapsed header stays a summary. */
  description?: ReactNode;
  /** A tag beside the title, e.g. "draft". */
  badge?: ReactNode;
  /** Right-aligned status line, the only thing visible when collapsed on desktop. */
  meta?: ReactNode;
  /** Cards that are somebody's main content open by default; settings lists do not. */
  defaultOpen?: boolean;
  /**
   * Keep the body mounted and hide it with `hidden` instead of unmounting. Required
   * when the body holds form state: collapsing must not throw away unsaved edits.
   */
  keepMounted?: boolean;
  /** Opt-in: also show the meta line on phones (truncated, never overflowing). */
  mobileMeta?: boolean;
  className?: string;
  contentClassName?: string;
  children: ReactNode;
}

/**
 * A card that folds. The header is the toggle, so a collapsed card has to say
 * enough on its own (title + `meta`) to be worth leaving shut.
 *
 * No `<details>` and no accordion library: `<details>` cannot be styled
 * consistently across browsers and the accordion package is not a dependency.
 */
export function CollapsibleCard({
  title,
  description,
  badge,
  meta,
  defaultOpen = false,
  keepMounted = false,
  mobileMeta = false,
  className,
  contentClassName,
  children,
}: CollapsibleCardProps) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();

  return (
    <div
      className={cn(
        "rounded-lg border border-border bg-card text-card-foreground shadow-paper",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={open || keepMounted ? contentId : undefined}
        className={cn(
          "flex w-full items-start gap-3 px-4 py-4 text-left transition-colors hover:bg-muted/40 sm:px-6",
          open && "border-b border-border",
        )}
      >
        <ChevronDown
          className={cn(
            "mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform",
            !open && "-rotate-90",
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-base font-semibold tracking-tight text-foreground sm:text-lg">
              {title}
            </span>
            {badge}
          </span>
          {description ? (
            <span className="mt-1 block text-sm text-muted-foreground">{description}</span>
          ) : null}
        </span>
        {meta ? (
          <span
            className={
              mobileMeta
                ? "min-w-0 flex-1 truncate text-xs text-muted-foreground sm:max-w-[40%] sm:flex-none"
                : "hidden max-w-[40%] shrink-0 truncate text-xs text-muted-foreground sm:block"
            }
          >
            {meta}
          </span>
        ) : null}
      </button>
      {keepMounted ? (
        <div id={contentId} hidden={!open} className={cn("p-4 sm:p-6", contentClassName)}>
          {children}
        </div>
      ) : open ? (
        <div id={contentId} className={cn("p-4 sm:p-6", contentClassName)}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
