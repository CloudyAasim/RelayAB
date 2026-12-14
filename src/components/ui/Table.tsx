/**
 * Table — a data table on the Breeze skeleton.
 *
 * Look — the reference sheet's borderless card, rounded 12px, on
 * `shadow-paper` (the sheet's own shadow is `0 1px 3px rgb(15 23 42 / .06)` —
 * `shadow-paper` is that shadow), with hairline row separators one step
 * lighter than the frame border (`border/60` — the sheet separates rows with
 * `#f1f5f9` against an `#e2e8f0` frame) and one hover surface
 * (`hover:bg-accent`).
 *
 * The head label carries `uppercase` + `tracking-wider`, as the sheet draws
 * it. At 12px the default spacing closes 「模型」 and 「API」 up until a
 * two-word header reads as one word.
 *
 * Alignment is a property of the column, not of a cell. The root sets
 * `text-left`, so a header and the cells under it share an edge without either
 * one opting in — which is what keeps a column readable when the header and
 * the values change independently. Only one kind of column overrides it:
 * figures, `text-right`, because digits are read from their right edge. The
 * action column keeps the default left edge like every other text column: its
 * header is a word (「操作」), and right-aligning the cells hung that word over
 * the trailing 「···」 while the primary button sat at the far left of the same
 * cell — a header pointing at the least prominent control in the row. Nothing
 * is centred: a centred word in a left-aligned table reads as a different kind
 * of value than the one beside it.
 *
 * `tabular-nums` on the table root: every numeric column in the app (credits,
 * tokens, counts, dates) then holds its columns still when the digits change
 * width, which is the difference between a column you can scan and one that
 * shivers on refresh. It costs nothing on Chinese text.
 *
 * A header cell never wraps. Table headers are one or two words, and when the
 * browser squeezed a column it broke 「模型映射」 into four stacked glyphs
 * rather than truncating anything: a header row 120 pixels tall. Making the
 * cell single-line pushes the width onto the body, where it belongs.
 *
 * The cells are `px-3` on a phone and `px-5` from `sm` up (the sheet's 20px):
 * a four-column table has to fit a 375px screen, and twenty pixels of padding
 * per column is twenty pixels of nothing to read.
 *
 * The table carries no minimum width of its own. Under `table-layout: auto` a
 * column never narrows past its longest unbreakable run, so the browser's own
 * min-content width *is* the floor, and the scroller above appears exactly
 * when the content cannot fit — never otherwise. A hand-written floor
 * (`min-w-[560px]`) broke that guarantee: the overview's two half-width panes
 * hand each table 435–534px between 1280 and 1477 viewports, more than the
 * 403/431px their columns ask for, and yet the floor forced a scrollbar onto
 * both. Nothing is gained by it either: a table narrower than its min-content
 * scrolls with or without the floor, and a table wider than it only converts
 * the extra room into column width, not into fewer wrapped lines.
 *
 * `bare` drops the table's own frame — rounding, shadow and surface. A table
 * that lives **inside** a card is that card's content, not a second surface:
 * framed, it reads as a box inside a box, with two borders and two shadows
 * eight pixels apart.
 */
import { cn } from "@/lib/utils";
import type { HTMLAttributes, ReactNode } from "react";

export function Table({
  children,
  className,
  bare = false,
}: {
  children: ReactNode;
  className?: string;
  /** No frame of its own — for a table that sits inside a card. */
  bare?: boolean;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden",
        !bare && "rounded-xl bg-card shadow-paper",
        className,
      )}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm tabular-nums">{children}</table>
      </div>
    </div>
  );
}

export function THead({ children }: { children: ReactNode }) {
  return (
    <thead className="border-b border-border">
      {children}
    </thead>
  );
}

export function TBody({ children }: { children: ReactNode }) {
  return <tbody className="divide-y divide-border/60">{children}</tbody>;
}

export function TR({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLTableRowElement> & { children: ReactNode }) {
  return (
    <tr className={cn("transition-colors hover:bg-accent", className)} {...rest}>
      {children}
    </tr>
  );
}

export function TH({ children, className, ...rest }: HTMLAttributes<HTMLTableCellElement> & { children: ReactNode }) {
  return (
    <th
      className={cn(
        "whitespace-nowrap px-3 py-3 align-middle text-xs font-semibold uppercase tracking-wider text-muted-foreground sm:px-5 sm:py-3.5",
        className,
      )}
      {...rest}
    >
      {children}
    </th>
  );
}

export function TD({ children, className, colSpan, ...rest }: HTMLAttributes<HTMLTableCellElement> & { children: ReactNode; className?: string; colSpan?: number }) {
  return (
    <td
      className={cn(
        "px-3 py-3.5 align-middle text-muted-foreground first:font-medium first:text-foreground sm:px-5 sm:py-4",
        className,
      )}
      colSpan={colSpan}
      {...rest}
    >
      {children}
    </td>
  );
}

export function EmptyState({ title, description, action, icon }: { title: string; description?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon && (
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
          {icon}
        </div>
      )}
      <p className="text-sm font-medium text-foreground">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-muted", className)} />;
}
