/**
 * Table — a data table on the Breeze skeleton.
 *
 * Look — a tinted head band (`bg-muted/50 text-muted-foreground text-xs
 * font-semibold`), hairline row separators at full `--border`, one hover
 * surface (`hover:bg-accent`), and uniform cells.
 *
 * The hover used to be `bg-muted/40`. `--accent` is the token the theme
 * reserves for exactly this — `globals.css` calls it "the pastel selection
 * tint, a hover surface, not a colour of its own" — and the rest of the app
 * already hovered with `accent`, so the table was the one surface that
 * answered a pointer in a different colour. The head label is
 * `text-muted-foreground` rather than a 70% mix of the body ink: a header is
 * a label, not text at reduced contrast, and the muted token carries exactly
 * that role.
 *
 * `tabular-nums` on the table root: every numeric column in the app (credits,
 * tokens, counts, dates) then holds its columns still when the digits change
 * width, which is the difference between a column you can scan and one that
 * shivers on refresh. It costs nothing on Chinese text.
 *
 * The separators used to be `divide-border/60`, and a 60% mix of the border
 * token on a white card was invisible on most screens: rows merged into one
 * block of text and the eye had to follow the padding to keep its place. The
 * head is the other half of that problem — `text-muted-foreground` at
 * `font-medium` is what Chinese body text already looks like on Windows,
 * because the system face has no 500 weight and the browser quietly falls back
 * to the regular one. `font-semibold` is the first weight the platform
 * actually honours.
 *
 * A header cell never wraps. Table headers are one or two words, and when the
 * browser squeezed a column it broke 「模型映射」 into four stacked glyphs
 * rather than truncating anything: a header row 120 pixels tall. Making the
 * cell single-line pushes the width onto the body, where it belongs.
 *
 * The cells are `px-3` on a phone and `px-4` from `sm` up: a four-column table
 * has to fit a 375px screen, and sixteen pixels of padding per column is
 * sixteen pixels of nothing to read.
 *
 * `bare` drops the table's own frame — border, rounding, shadow and surface.
 * A table that lives **inside** a card is that card's content, not a second
 * surface: framed, it reads as a box inside a box, with two borders and two
 * shadows eight pixels apart.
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
        !bare && "rounded-lg border border-border bg-card shadow-card",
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
    <thead className="border-b border-border bg-muted/50">
      {children}
    </thead>
  );
}

export function TBody({ children }: { children: ReactNode }) {
  return <tbody className="divide-y divide-border">{children}</tbody>;
}

export function TR({ children, className, ...rest }: HTMLAttributes<HTMLTableRowElement> & { children: ReactNode }) {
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
        "whitespace-nowrap px-3 py-3 align-middle text-xs font-semibold text-muted-foreground sm:px-4",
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
    <td className={cn("px-3 py-3 align-middle sm:px-4", className)} colSpan={colSpan} {...rest}>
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
