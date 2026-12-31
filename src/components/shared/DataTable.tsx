import type { ReactNode } from "react";
import { Table } from "@/components/ui/Table";
import { cn } from "@/lib/utils";

export function DataTable({
  children,
  className,
  bare = false,
  loading = false,
  error,
  onRetry,
  empty,
  emptyTitle,
  emptyDescription,
}: {
  children: ReactNode;
  className?: string;
  /** Render the ledger table as-is (no card chrome), preserving sticky/empty layout. */
  bare?: boolean;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  empty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  if (loading) {
    return (
      <div className="space-y-2 rounded-md border border-border bg-card p-4" aria-busy="true">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-9 animate-pulse rounded-sm bg-muted" />
        ))}
      </div>
    );
  }
  if (error) {
    return (
      <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
        <p>{error}</p>
        {onRetry && (
          <button type="button" onClick={onRetry} className="mt-2 underline underline-offset-2">
            Retry
          </button>
        )}
      </div>
    );
  }
  if (empty) {
    return (
      <div className="rounded-md border border-dashed border-border px-4 py-10 text-center">
        <p className="text-sm font-medium text-foreground">{emptyTitle}</p>
        {emptyDescription && <p className="mt-1 text-sm text-muted-foreground">{emptyDescription}</p>}
      </div>
    );
  }
  return (
    <Table bare={bare} className={cn(!bare && "rounded-lg border border-border", className)}>
      {children}
    </Table>
  );
}
