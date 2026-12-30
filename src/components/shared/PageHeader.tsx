import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
  inline = false,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  breadcrumb?: ReactNode;
  inline?: boolean;
  className?: string;
}) {
  return (
    <header data-page-header className={cn("min-w-0", className)}>
      {breadcrumb && <div className="mb-2 text-sm text-muted-foreground">{breadcrumb}</div>}
      <div
        className={cn(
          inline
            ? "flex flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2"
            : "flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3",
        )}
      >
        <div className="min-w-0">
          <h2 className="text-3xl font-semibold leading-[1.1] tracking-[-0.02em] text-foreground sm:text-4xl">
            {title}
          </h2>
          {description != null && (
            <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              {description}
            </p>
          )}
        </div>
        {actions != null && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
    </header>
  );
}
