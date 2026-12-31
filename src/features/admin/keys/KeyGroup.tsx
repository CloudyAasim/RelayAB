"use client";

/**
 * One collapsible group of keys on /admin/accounts/keys.
 *
 * A client component only for the open/closed bit of state — every row inside
 * is server-rendered and arrives as `children`. That split is forced by the
 * status cell: `KeyStatusBadge` is an async server component (it reads the
 * locale cookie) and cannot be imported from a client module, so the table
 * must stay on the server and the collapser has to wrap it rather than own it.
 *
 * Closed by default. Keys are bucketed by owner, and an install with a hundred
 * accounts gave a hundred expanded tables — a page that opened on thousands of
 * rows nobody asked to see, every one of them rendered to say so. Closed, it is
 * one line per owner: who, how many keys, what is left in the pool. Those are
 * the facts that decide whether a group is worth opening, so the header has to
 * carry them; a collapsed group showing nothing but a name is a group nobody
 * can tell whether to open.
 */
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/utils";

export function KeyGroup({
  label,
  meta,
  metaTitle,
  countLabel,
  toggleHint,
  children,
}: {
  /** The owner's identity, which is what the keys below have in common. */
  label: string;
  /**
   * What the group's keys share, right-aligned in the header: the owner's
   * remaining pool, for an owner group. Optional because a plan group has no
   * pool of its own — and because the count badge already states the size, so
   * passing the count here would make the header say one thing twice.
   */
  meta?: string;
  /**
   * The pool at full precision, for `meta`'s own tooltip.
   *
   * On the header button, not on the row: the button already carries
   * `toggleHint`, and a `title` on it would win over the hint for the whole
   * row. This goes on the span that prints the figure, so the hover says what
   * the compressed pair stands for and nothing else.
   */
  metaTitle?: string;
  /** How many keys are inside, so a collapsed group still says something. */
  countLabel: string;
  /** A tooltip for the header button, which is a chevron and a name. */
  toggleHint: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <section>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        title={toggleHint}
        className="flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-muted/40 sm:px-4"
      >
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
            !open && "-rotate-90",
          )}
        />
        <span className="truncate font-medium text-foreground">{label}</span>
        <Badge tone="neutral">{countLabel}</Badge>
        {meta ? (
          <span className="ml-auto shrink-0 text-xs text-muted-foreground" title={metaTitle}>
            {meta}
          </span>
        ) : null}
      </button>
      {open && <div className="pb-2 sm:pb-3">{children}</div>}
    </section>
  );
}
