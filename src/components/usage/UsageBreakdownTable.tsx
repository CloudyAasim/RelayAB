import Link from "next/link";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { ProgressBar } from "@/components/ui/ProgressBar";
import {
  cn,
  exactTitle,
  formatCredits,
  formatCreditsExact,
  formatNumber,
  formatNumberExact,
} from "@/lib/utils";
import { metricValue, type UsageGroupRow, type UsageMetric } from "@/lib/usage/report";
import type { Locale } from "@/lib/i18n/dict";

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
  /**
   * The interface language, which picks the compact-number ladder (万/亿 vs
   * K/M/B/T). This is a server component, so it arrives as a prop from the
   * page's `getT()` rather than from a hook.
   */
  locale: Locale;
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
  locale,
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
    <Table bare className="[&_td]:py-2 [&_th]:py-2">
      <THead>
        <TR>
          <TH className="whitespace-nowrap">{headers.item}</TH>
          <TH className={cn("text-right", emph("requests"))}>{headers.requests}</TH>
          <TH className={cn("text-right", emph("tokens"))}>{headers.tokens}</TH>
          {!hideCredits && (
            <TH className={cn("text-right", emph("credits"))}>{headers.credits}</TH>
          )}
          <TH className={cn("text-right", emph("images"))}>{headers.images}</TH>
          {shareOf && <TH className="text-right">{headers.share}</TH>}
          {/* Not `text-right`: this column is a link, not a figure, so it keeps
              the table's default left edge like the row label above it
              (see `components/ui/Table.tsx`). */}
          {detailLabel && <TH>{headers.actions}</TH>}
        </TR>
      </THead>
      <TBody>
        {rows.map((row) => (
          <TR key={row.id}>
            <TD className="whitespace-nowrap">
              <div className="font-medium">{row.label}</div>
              {row.sublabel && (
                <div className="font-mono text-xs text-muted-foreground">
                  {row.sublabel}
                </div>
              )}
            </TD>
            <TD
              className={cn("whitespace-nowrap text-right tabular-nums", emph("requests"))}
              title={exactTitle(formatNumber(row.requests, locale), formatNumberExact(row.requests))}
            >
              {formatNumber(row.requests, locale)}
            </TD>
            <TD
              className={cn("whitespace-nowrap text-right tabular-nums", emph("tokens"))}
              title={exactTitle(formatNumber(row.totalTokens, locale), formatNumberExact(row.totalTokens))}
            >
              {formatNumber(row.totalTokens, locale)}
            </TD>
            {!hideCredits && (
              <TD
                className={cn("whitespace-nowrap text-right tabular-nums", emph("credits"))}
                title={exactTitle(formatCredits(row.creditsUsed, locale), formatCreditsExact(row.creditsUsed))}
              >
                {formatCredits(row.creditsUsed, locale)}
              </TD>
            )}
            <TD
              className={cn("whitespace-nowrap text-right tabular-nums", emph("images"))}
              title={exactTitle(formatNumber(row.images, locale), formatNumberExact(row.images))}
            >
              {formatNumber(row.images, locale)}
            </TD>
            {shareOf && (
              <TD className="text-right">
                <div className="flex items-center justify-end gap-2 tabular-nums">
                  <ProgressBar
                    pct={sharePct(row)}
                    className="hidden w-[110px] shrink-0 sm:inline-block"
                  />
                  <span className="w-12 shrink-0 text-right sm:w-14">{share(row)}</span>
                </div>
              </TD>
            )}
            {detailLabel && (
              <TD>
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
            <TD className="whitespace-nowrap text-muted-foreground">{totalLabel}</TD>
            <TD
              className="whitespace-nowrap text-right tabular-nums"
              title={exactTitle(formatNumber(totals.requests, locale), formatNumberExact(totals.requests))}
            >
              {formatNumber(totals.requests, locale)}
            </TD>
            <TD
              className="whitespace-nowrap text-right tabular-nums"
              title={exactTitle(
                formatNumber(totals.totalTokens, locale),
                formatNumberExact(totals.totalTokens),
              )}
            >
              {formatNumber(totals.totalTokens, locale)}
            </TD>
            {!hideCredits && (
              <TD
                className="whitespace-nowrap text-right tabular-nums"
                title={exactTitle(
                  formatCredits(totals.creditsUsed, locale),
                  formatCreditsExact(totals.creditsUsed),
                )}
              >
                {formatCredits(totals.creditsUsed, locale)}
              </TD>
            )}
            <TD
              className="whitespace-nowrap text-right tabular-nums"
              title={exactTitle(formatNumber(totals.images, locale), formatNumberExact(totals.images))}
            >
              {formatNumber(totals.images, locale)}
            </TD>
            {shareOf && (
              <TD className="text-right">
                <div className="flex items-center justify-end gap-2 tabular-nums">
                  {shareTotal > 0 && (
                    <ProgressBar pct={100} className="hidden w-[110px] shrink-0 sm:inline-block" />
                  )}
                  <span className="w-12 shrink-0 text-right sm:w-14">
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
