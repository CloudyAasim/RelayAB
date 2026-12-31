/**
 * Card — a quiet paper panel.
 *
 * The redesign keeps cards for genuinely bounded objects (a form, a usage
 * board, a plan card) but removes shadows: separation comes from the hairline
 * border and the page's whitespace.
 */
import { cn, exactTitle } from "@/lib/utils";
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  padded?: boolean;
}

const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ className, padded = true, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "rounded-lg border border-border bg-card text-card-foreground",
        padded && "p-4 sm:p-6",
        className,
      )}
      {...props}
    />
  ),
);
Card.displayName = "Card";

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
      <div className="min-w-0">
        <h2 className="text-base font-semibold tracking-tight text-foreground sm:text-lg">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

interface StatCardProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  label: string;
  value: string | number;
  exact?: string;
  icon?: ReactNode;
  tone?: "neutral" | "primary" | "success" | "warning" | "danger" | "info";
}

const iconToneClass: Record<NonNullable<StatCardProps["tone"]>, string> = {
  neutral: "bg-muted text-muted-foreground",
  primary: "bg-primary/10 text-primary",
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  danger: "bg-destructive/10 text-destructive",
  info: "bg-info/10 text-info",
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
        "min-w-0 rounded-lg border border-border bg-card p-3 transition-colors sm:p-4",
        className,
      )}
      {...rest}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {icon && (
          <span
            className={cn(
              "hidden h-7 w-7 shrink-0 items-center justify-center rounded sm:flex",
              iconToneClass[tone],
            )}
          >
            {icon}
          </span>
        )}
      </div>
      <div
        className="mt-1.5 min-w-0 break-words font-mono text-xl font-medium tabular-nums tracking-tight text-foreground sm:text-2xl"
        title={exactTitle(String(value), exact)}
      >
        {value}
      </div>
    </div>
  );
}

export { Card, CardHeader, StatCard };
