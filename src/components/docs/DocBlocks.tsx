import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Flat task-oriented blocks used by the concise docs. They deliberately carry
 * no card chrome: the chapter title is the page heading and the body is a
 * short answer, not a second dashboard inside the reader.
 */
export function DocTask({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <article className={cn("min-w-0 space-y-4", className)}>
      <h1 className="sr-only text-lg font-semibold tracking-tight text-foreground lg:not-sr-only lg:block">
        {title}
      </h1>
      {children}
    </article>
  );
}

export function DocSteps({ steps }: { steps: ReactNode[] }) {
  return (
    <ol className="space-y-2 text-sm text-muted-foreground">
      {steps.map((step, index) => (
        <li key={index} className="flex gap-2.5">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-medium text-primary">
            {index + 1}
          </span>
          <span className="min-w-0">{step}</span>
        </li>
      ))}
    </ol>
  );
}

export function DocKeyValue({
  label,
  children,
  mono = false,
}: {
  label: string;
  children: ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className={cn("min-w-0 break-all text-foreground", mono && "font-mono")}>
        {children}
      </span>
    </div>
  );
}

export function DocWarning({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p
      role="note"
      className={cn(
        "rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs leading-relaxed text-foreground",
        className,
      )}
    >
      {children}
    </p>
  );
}

/** Secondary details stay one tap away instead of turning a chapter into a wall. */
export function DocDetails({
  summary,
  children,
  className,
}: {
  summary: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details className={cn("rounded-md border border-border bg-muted/30", className)}>
      <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-medium text-foreground">
        {summary}
      </summary>
      <div className="space-y-3 border-t border-border px-3 py-3">{children}</div>
    </details>
  );
}
