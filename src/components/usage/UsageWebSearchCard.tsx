import { Card, CardHeader } from "@/components/ui/Card";
import { InfoHint } from "@/components/ui/InfoHint";
import {
  exactTitle,
  formatCredits,
  formatCreditsExact,
  formatNumber,
  formatNumberExact,
} from "@/lib/utils";
import type { UsageSummary } from "@/lib/usage/report";
import type { Locale } from "@/lib/i18n/dict";

interface Props {
  /** The subset's own totals. */
  summary: UsageSummary;
  /** The whole report's credits, for the share line. */
  totalCredits: number;
  /** Picks the compact ladder: 万/亿 in Chinese, K/M/B/T in English. */
  locale: Locale;
  labels: {
    title: string;
    description: string;
    calls: string;
    credits: string;
    share: string;
    empty: string;
    subsetHint: string;
  };
}

/**
 * How much of the selected range was web search.
 *
 * Deliberately a card rather than an extra row in the breakdown table. Search
 * rows are already inside every total and every breakdown — this is the same
 * money counted a second way, to answer "how much of it was search". A row in
 * the table would look like one more category to add up.
 */
export function UsageWebSearchCard({ summary, totalCredits, locale, labels }: Props) {
  const share =
    totalCredits > 0 ? Math.min(100, (summary.creditsUsed / totalCredits) * 100) : null;

  return (
    <Card padded={false} className="p-2.5 sm:p-3">
      <CardHeader
        title={
          <span className="flex items-center gap-1.5">
            {labels.title}
            <InfoHint text={labels.description} />
          </span>
        }
      />
      {summary.requests === 0 ? (
        <p className="text-xs text-muted-foreground">{labels.empty}</p>
      ) : (
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <div className="min-w-0">
            <p className="truncate text-xs text-muted-foreground" title={labels.calls}>{labels.calls}</p>
            {/* Same rule as everywhere else a figure is compressed: the hover
                carries the digits only when the ones on screen are not them. */}
            <p
              className="mt-0.5 break-words text-base font-medium tabular-nums"
              title={exactTitle(
                formatNumber(summary.requests, locale),
                formatNumberExact(summary.requests),
              )}
            >
              {formatNumber(summary.requests, locale)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs text-muted-foreground" title={labels.credits}>{labels.credits}</p>
            <p
              className="mt-0.5 break-words text-base font-medium tabular-nums"
              title={exactTitle(
                formatCredits(summary.creditsUsed, locale),
                formatCreditsExact(summary.creditsUsed),
              )}
            >
              {formatCredits(summary.creditsUsed, locale)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs text-muted-foreground" title={labels.share}>{labels.share}</p>
            <p className="mt-0.5 break-words text-base font-medium tabular-nums">
              {share === null ? "—" : `${share.toFixed(1)}%`}
            </p>
          </div>
        </div>
      )}
      {summary.requests > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">{labels.subsetHint}</p>
      )}
    </Card>
  );
}
