import Link from "next/link";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { cn, formatCredits, formatNumber } from "@/lib/utils";
import { metricValue, type UsageGroupRow, type UsageMetric } from "@/lib/usage/report";

export interface UsageBreakdownRow extends UsageGroupRow {
  /** Display label (key name, model id, username…). */
  label: string;
  /** Secondary line, e.g. the masked key prefix. */
  sublabel?: string;
  /** Optional drill-down target. */
  href?: string;
}

interface Props {
  rows: UsageBreakdownRow[];
  emptyLabel: string;
  headers: {
    item: string;
    requests: string;
    tokens: string;
    credits: string;
    images: string;
    actions: string;
    /** Header for the percentage column; only read when `shareOf` is set. */
    share?: string;
    /** Label of the totals row; only read when `totalLabel` is set. */
    total?: string;
  };
  /** Column to bold, matching the chart/ranking metric. */
  emphasis?: UsageMetric;
  /** When set, renders a trailing drill-down column. */
  detailLabel?: string;
  /**
   * When set, renders a percentage column: this row's value of that metric as
   * a share of every row in the table. The rows arrive sorted by the same
   * metric, so the column reads as a ranking bar in text.
   */
  shareOf?: UsageMetric;
  /** When set, renders a totals footer with the given label. */
  totalLabel?: string;
  /**
   * Drop the credits column and its footer cell.
   *
   * Plan usage is never billed by this relay, so that column is a zero on every
   * row there. Defaults to `false` — the credits page exists to show it.
   */
  hideCredits?: boolean;
}

export function UsageBreakdownTable({
  rows,
  emptyLabel,
  headers,
  emphasis,
  detailLabel,
  shareOf,
  totalLabel,
  hideCredits = false,
}: Props) {
  if (rows.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">{emptyLabel}</p>
    );
  }

  const emph = (metric: UsageMetric) =>
    emphasis === metric ? "font-semibold text-foreground" : undefined;

  const shareTotal = shareOf
    ? rows.reduce((sum, row) => sum + metricValue(row, shareOf), 0)
    : 0;
  /** Raw percentage, for the bar's width. `0` when there is nothing to share. */
  const sharePct = (row: UsageBreakdownRow) =>
    shareOf && shareTotal > 0 ? (metricValue(row, shareOf) / shareTotal) * 100 : 0;
  const share = (row: UsageBreakdownRow) =>
    shareOf && shareTotal > 0 ? `${sharePct(row).toFixed(1)}%` : "—";

  const totals = rows.reduce(
    (sum, row) => ({
      requests: sum.requests + row.requests,
      totalTokens: sum.totalTokens + row.totalTokens,
      creditsUsed: sum.creditsUsed + row.creditsUsed,
      images: sum.images + row.images,
    }),
    { requests: 0, totalTokens: 0, creditsUsed: 0, images: 0 },
  );

  return (
    <Table bare>
      <THead>
        <TR>
          <TH>{headers.item}</TH>
          <TH className={cn("text-right", emph("requests"))}>{headers.requests}</TH>
          <TH className={cn("text-right", emph("tokens"))}>{headers.tokens}</TH>
          {!hideCredits && (
            <TH className={cn("text-right", emph("credits"))}>{headers.credits}</TH>
          )}
          <TH className={cn("text-right", emph("images"))}>{headers.images}</TH>
          {shareOf && <TH className="text-right">{headers.share}</TH>}
          {detailLabel && <TH className="text-right">{headers.actions}</TH>}
        </TR>
      </THead>
      <TBody>
        {rows.map((row) => (
          <TR key={row.id}>
            <TD>
              <div className="font-medium">{row.label}</div>
              {row.sublabel && (
                <div className="font-mono text-xs text-muted-foreground">
                  {row.sublabel}
                </div>
              )}
            </TD>
            <TD className={cn("text-right tabular-nums", emph("requests"))}>
              {formatNumber(row.requests)}
            </TD>
            <TD className={cn("text-right tabular-nums", emph("tokens"))}>
              {formatNumber(row.totalTokens)}
            </TD>
            {!hideCredits && (
              <TD className={cn("text-right tabular-nums", emph("credits"))}>
                {formatCredits(row.creditsUsed)}
              </TD>
            )}
            <TD className={cn("text-right tabular-nums", emph("images"))}>
              {formatNumber(row.images)}
            </TD>
            {shareOf && (
              <TD className="text-right">
                <div className="flex items-center justify-end gap-2 tabular-nums">
                  <ShareBar pct={sharePct(row)} />
                  <span className="w-14 shrink-0 text-right">{share(row)}</span>
                </div>
              </TD>
            )}
            {detailLabel && (
              <TD className="text-right">
                {row.href ? (
                  <Link href={row.href} className="text-sm text-primary hover:underline">
                    {detailLabel}
                  </Link>
                ) : null}
              </TD>
            )}
          </TR>
        ))}
      </TBody>
      {totalLabel && (
        <tfoot>
          <tr className="border-t border-border bg-muted/30 font-medium">
            <TD className="text-muted-foreground">{totalLabel}</TD>
            <TD className="text-right tabular-nums">{formatNumber(totals.requests)}</TD>
            <TD className="text-right tabular-nums">{formatNumber(totals.totalTokens)}</TD>
            {!hideCredits && (
              <TD className="text-right tabular-nums">{formatCredits(totals.creditsUsed)}</TD>
            )}
            <TD className="text-right tabular-nums">{formatNumber(totals.images)}</TD>
            {shareOf && (
              <TD className="text-right">
                <div className="flex items-center justify-end gap-2 tabular-nums">
                  {shareTotal > 0 && <ShareBar pct={100} />}
                  <span className="w-14 shrink-0 text-right">
                    {shareTotal > 0 ? "100.0%" : "—"}
                  </span>
                </div>
              </TD>
            )}
            {detailLabel && <TD>{null}</TD>}
          </tr>
        </tfoot>
      )}
    </Table>
  );
}

/**
 * The share column's bar: a 72px track with a filled portion.
 *
 * The reference sheet draws this with two gradient stops (sky → indigo). The
 * app owns exactly one accent token, and a second hue introduced just for a
 * bar would be the only place in the product using it — `bg-primary` keeps the
 * column reading as part of the same UI. Hidden below `sm`: 72px of a 375px
 * screen is a fifth of the row, and the percentage beside it already says the
 * same thing.
 */
function ShareBar({ pct }: { pct: number }) {
  const width = Math.max(0, Math.min(100, pct));
  return (
    <span
      aria-hidden
      className="hidden h-1.5 w-[72px] shrink-0 overflow-hidden rounded-full bg-muted sm:block"
    >
      <span className="block h-full rounded-full bg-primary" style={{ width: `${width}%` }} />
    </span>
  );
}
