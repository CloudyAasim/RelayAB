/**
 * Card — surface container.
 *
 *   <Card>
 *     <CardHeader title="…" description="…" action={…} />
 *     …content…
 *   </Card>
 */
import { cn, exactTitle } from "@/lib/utils";
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";

/** Card root container. */
interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /**
   * Inset the card's own content (`p-4 sm:p-6`).
   *
   * Defaults to true because most call sites expect the surface to pad itself.
   * Pass `padded={false}` when composing with a table or other child that pads
   * its own content.
   */
  padded?: boolean;
}

const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ className, padded = true, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "rounded-lg border border-border bg-card text-card-foreground shadow-paper",
        padded && "p-4 sm:p-6",
        className,
      )}
      {...props}
    />
  ),
);
Card.displayName = "Card";

/** Card header with an optional description and action. */
function CardHeader({
  title,
  description,
  action,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-col gap-2 sm:mb-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div>
        <h2 className="text-base font-semibold tracking-tight text-foreground sm:text-lg">{title}</h2>
        {description && (
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/**
 * StatCard — small stat card for dashboard overviews.
 * Responsive: stacks on narrow screens, side-by-side on wider.
 *
 * **A label and a number. Nothing else.**
 *
 * It used to take a `hint` and a `trend` as well, and every page that used
 * them paid for a line of small text under a number that the number already
 * answered — 「8」 with 「8 已启用密钥」 beneath it, while the page said the
 * same thing again in the panel below. So the props are gone: a tile that
 * needs a second line to explain itself is a card that wants two fields, not
 * a caption.
 */
interface StatCardProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  label: string;
  value: string | number;
  /**
   * The figure at full precision, for the value's `title`.
   *
   * `value` is what fits the tile; a lifetime total does not, and `4.62亿` is
   * a number the reader cannot add to anything. Hovering the figure itself
   * reveals `462,065,977` — and only when the two differ, since a tooltip that
   * repeats the digits already on screen teaches nothing.
   */
  exact?: string;
  icon?: ReactNode;
  tone?: "neutral" | "primary" | "success" | "warning" | "danger" | "info" | "orange";
}

const iconToneClass: Record<NonNullable<StatCardProps["tone"]>, string> = {
  neutral: "bg-muted text-muted-foreground",
  primary: "bg-primary/10 text-primary",
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  danger: "bg-destructive/10 text-destructive",
  info: "bg-info/10 text-info",
  orange: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400",
};

function StatCard({
  label,
  value,
  exact,
  icon,
  tone = "neutral",
  className,
  ...rest
}: StatCardProps) {
  return (
    <div
      className={cn(
        // 12/16px, on the 4px grid — and the same family the content cards
        // use, so a stat tile and a card around it do not look like two
        // different products.
        "min-w-0 rounded-lg border border-border bg-card p-3 shadow-paper transition-colors sm:p-4",
        className,
      )}
      {...rest}
    >
      {/*
        The label and the icon share one line, and the icon is centred on it.

        They used to be aligned to the top, which left the label sitting at
        the top edge of a 32px icon with 16 pixels of nothing under it — the
        tile read as taller than the two lines it holds.

        On a narrow screen the icon goes away altogether: it is decoration, and
        a tile two-up on a phone is 160 pixels wide, where a 28-pixel chip
        beside the label is a fifth of the row spent on something that says
        nothing the label does not. The label's own line drops from 28 pixels
        to 16, and with it the tile's height.
      */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs uppercase tracking-wider text-muted-foreground sm:text-xs">
          {label}
        </span>
        {icon && (
          <span
            className={cn(
              "hidden h-7 w-7 shrink-0 items-center justify-center rounded-md sm:flex sm:h-8 sm:w-8",
              iconToneClass[tone],
            )}
          >
            {icon}
          </span>
        )}
      </div>
      {/*
        `break-words`, not `truncate`: a tile two-up on a phone is 160 pixels
        wide, and 「462,065…」 is a number the reader cannot use. A wrapped
        figure is ugly for one row; an ellipsis is wrong forever.
      */}
      <div
        className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:mt-2 sm:text-2xl min-w-0 break-words"
        title={exactTitle(String(value), exact)}
      >
        {value}
      </div>
    </div>
  );
}

export { Card, CardHeader, StatCard };
