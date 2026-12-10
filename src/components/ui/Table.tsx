/**
 * Table — a data table on the Breeze skeleton.
 *
 * Look — the reference sheet's "minimal lines + left status bar" template: a
 * borderless card, rounded 12px, on `shadow-paper` (the sheet's own shadow is
 * `0 1px 3px rgb(15 23 42 / .06)` — `shadow-paper` is that shadow), hairline
 * row separators one step lighter than the frame border (`border/60` — the
 * sheet separates rows with `#f1f5f9` against an `#e2e8f0` frame), one hover
 * surface (`hover:bg-accent`), and a 3px status bar in the gutter of every
 * row's first cell.
 *
 * The head label carries `uppercase` + `tracking-wider`, as the sheet draws
 * it. At 12px the default spacing closes 「模型」 and 「API」 up until a
 * two-word header reads as one word.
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
 * per column is twenty pixels of nothing to read. The first cell gets extra
 * left padding on the desktop (`sm:first:pl-7`, the sheet's 28px) so the
 * status bar has a gutter to sit in.
 *
 * Every row carries a `tone` — painted as a hairline bar in the gutter of
 * its first cell, the status of a row then legible from the far left of the
 * table, without reading the badge three columns over. The default is
 * `neutral`: the sheet paints a grey bar on every row and lets colour mark
 * the exceptions, so a row without a status still reads as a row. The bar
 * is a pseudo-element of `td:first-child` rather than of the row — a `<tr>`
 * is a table-row box and browsers do not render pseudo-elements on it. It
 * is 20px tall, stretches to 34px under the pointer (the sheet's
 * `transition: height .25s ease`), and sits in the first cell's gutter so
 * turning it on moves no pixel of the layout.
 *
 * `bare` drops the table's own frame — rounding, shadow and surface. A table
 * that lives **inside** a card is that card's content, not a second surface:
 * framed, it reads as a box inside a box, with two borders and two shadows
 * eight pixels apart.
 */
import { cn } from "@/lib/utils";
import type { HTMLAttributes, ReactNode } from "react";

/**
 * Tone of a row, used to paint the left bar. The bar is a pseudo-element of
 * the first cell, not of the row: a `<tr>` cannot hold one.
 */
export type TRTone = "ok" | "warn" | "danger" | "neutral";

const TR_TONE_BAR: Record<TRTone, string> = {
  ok: "[&>td:first-child]:before:bg-success",
  warn: "[&>td:first-child]:before:bg-warning",
  danger: "[&>td:first-child]:before:bg-destructive",
  neutral: "[&>td:first-child]:before:bg-border",
};

/**
 * The bar itself: 3px wide, 20px tall, 3px radius, centered on the first
 * cell's vertical axis; `[&>td:first-child]` composes the whole thing onto the
 * cell so nothing leaks onto the row or the table. Under the pointer it
 * grows to 34px over 250ms, as the sheet draws it.
 */
const TR_TONE_BAR_BASE =
  "[&>td:first-child]:before:absolute [&>td:first-child]:before:left-0 [&>td:first-child]:before:top-1/2 [&>td:first-child]:before:h-5 [&>td:first-child]:before:w-[3px] [&>td:first-child]:before:-translate-y-1/2 [&>td:first-child]:before:rounded-[3px] [&>td:first-child]:before:content-[''] [&>td:first-child]:before:transition-[height] [&>td:first-child]:before:duration-[250ms] hover:[&>td:first-child]:before:h-[34px]";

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
        <table className="w-full min-w-[560px] text-left text-sm tabular-nums">{children}</table>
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
  tone = "neutral",
  ...rest
}: HTMLAttributes<HTMLTableRowElement> & {
  children: ReactNode;
  /** Tone of the row, painted as a left bar on the first cell. */
  tone?: TRTone;
}) {
  return (
    <tr
      className={cn(
        "transition-colors hover:bg-accent",
        TR_TONE_BAR_BASE,
        TR_TONE_BAR[tone],
        className,
      )}
      {...rest}
    >
      {children}
    </tr>
  );
}

export function TH({ children, className, ...rest }: HTMLAttributes<HTMLTableCellElement> & { children: ReactNode }) {
  return (
    <th
      className={cn(
        "whitespace-nowrap px-3 py-3 align-middle text-xs font-semibold uppercase tracking-wider text-muted-foreground first:pl-4 sm:px-5 sm:py-3.5 sm:first:pl-7",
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
        "px-3 py-3.5 align-middle text-muted-foreground first:relative first:pl-4 first:font-medium first:text-foreground sm:px-5 sm:py-4 sm:first:pl-7",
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
