"use client";

/**
 * One collapsible group of keys on /admin/keys.
 *
 * A client component only for the open/closed bit of state — every row inside
 * is server-rendered and arrives as `children`. That split is forced by the
 * status cell: `KeyStatusBadge` is an async server component (it reads the
 * locale cookie) and cannot be imported from a client module, so the table
 * must stay on the server and the collapser has to wrap it rather than own it.
 *
 * Open by default. The ask was that a group *can* be collapsed; starting every
 * group closed would turn the page into a list of names, and the operator who
 * came to read keys would have to click before seeing one.
 */
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/utils";

export function KeyGroup({
  label,
  meta,
  countLabel,
  toggleHint,
  children,
}: {
  /** The owner's identity, which is what the keys below have in common. */
  label: string;
  /** The owner's remaining pool — a property of the account, not of a key. */
  meta: string;
  /** How many keys are inside, so a collapsed group still says something. */
  countLabel: string;
  /** A tooltip for the header button, which is a chevron and a name. */
  toggleHint: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);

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
        <span className="ml-auto shrink-0 text-xs text-muted-foreground">{meta}</span>
      </button>
      {open && <div className="pb-2 sm:pb-3">{children}</div>}
    </section>
  );
}