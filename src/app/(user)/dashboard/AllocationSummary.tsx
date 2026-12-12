"use client";

import { useLocale, useT } from "@/components/i18n/I18nProvider";
import { AllowedModelsSummary } from "@/components/models/AllowedModelsSummary";
import { ProgressBar, type ProgressTone } from "@/components/ui/ProgressBar";
import { formatCredits, formatCreditsExact, formatNumber, formatNumberExact, exactTitle } from "@/lib/utils";
import type { ModelGroup } from "@/lib/admin/model-groups";
import { ListChecks, KeyRound, Wallet } from "lucide-react";

interface Props {
  quotaType: "credits" | "tokens";
  quotaLimit: number;
  quotaUsed: number;
  /** `null` = every model; `[]` = none. */
  allowedModels: string[] | null;
  /** The catalogue's kinds, so the whitelist can be shown grouped by kind. */
  modelGroups: ModelGroup[];
  maxActiveKeys: number;
  activeKeyCount: number;
}

/**
 * Balance and the two policy figures on one band.
 *
 * They were three separate bordered panels, which on a phone put two 84-pixel
 * boxes between the balance and the key list — three answers to "how much can I
 * spend, and with what" stacked vertically, each mostly whitespace.
 */
export function AllocationSummary({
  quotaType,
  quotaLimit,
  quotaUsed,
  allowedModels,
  modelGroups,
  maxActiveKeys,
  activeKeyCount,
}: Props) {
  const t = useT();
  const locale = useLocale();
  const unitLabel = t("admin.keys.create.quotaType." + quotaType);

  /**
   * The compact figure next to the digits it stands for.
   *
   * A lifetime pool reads 「4.62亿」 once it is busy enough, and the balance is
   * the one number on this band a reader may want to add up — so the hover
   * carries the exact total. `exactTitle` keeps the tooltip off when the two
   * strings are the same: repeating what is already on screen teaches nothing.
   */
  const figure = (n: number) => ({
    shown: quotaType === "tokens" ? formatNumber(n, locale) : formatCredits(n, locale),
    full: quotaType === "tokens" ? formatNumberExact(n) : formatCreditsExact(n),
  });

  const remaining = Math.max(0, quotaLimit - quotaUsed);
  const pct = quotaLimit > 0 ? Math.min(100, (quotaUsed / quotaLimit) * 100) : 0;
  const exhausted = quotaLimit > 0 && quotaUsed >= quotaLimit;
  const neverGranted = quotaLimit === 0;

  const balance = figure(remaining);
  const used = figure(quotaUsed);

  const barTone: ProgressTone = exhausted ? "danger" : pct >= 80 ? "warn" : "primary";

  return (
    <div className="rounded-lg border border-border bg-card p-3 shadow-paper sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Wallet className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">
                {t("dashboard.pool.title")}
              </span>
              <span
                className="min-w-0 break-words text-lg font-semibold tracking-tight text-foreground sm:text-xl"
                title={neverGranted ? undefined : exactTitle(balance.shown, balance.full)}
              >
                {neverGranted ? t("dashboard.pool.none") : `${balance.shown} ${unitLabel}`}
              </span>
              {exhausted && (
                <span className="rounded-md border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">
                  {t("dashboard.pool.exhausted")}
                </span>
              )}
            </div>
            <div
              className="mt-0.5 break-words text-xs text-muted-foreground"
              title={
                neverGranted || !exactTitle(used.shown, used.full)
                  ? undefined
                  : t("dashboard.pool.used", { used: `${used.full} ${unitLabel}` })
              }
            >
              {neverGranted
                ? t("dashboard.pool.noneHint")
                : t("dashboard.pool.used", { used: `${used.shown} ${unitLabel}` })}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <Meta
            icon={<ListChecks className="h-3.5 w-3.5" />}
            label={t("dashboard.allocation.modelWhitelist")}
            value={
              // The names live behind the count: printed in full they run to three
              // lines here and push the key list off the fold.
              <AllowedModelsSummary allowedModels={allowedModels} groups={modelGroups} align="start" />
            }
          />
          <Meta
            icon={<KeyRound className="h-3.5 w-3.5" />}
            label={t("dashboard.allocation.activeKeys")}
            value={maxActiveKeys > 0 ? `${activeKeyCount} / ${maxActiveKeys}` : `${activeKeyCount}`}
          />
        </div>
      </div>

      {!neverGranted && (
        <div className="mt-2.5 flex items-center gap-2">
          <ProgressBar pct={pct} tone={barTone} className="flex-1" />
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{Math.round(pct)}%</span>
          <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
            {t("dashboard.pool.sharedByKeys")}
          </span>
        </div>
      )}
    </div>
  );
}

function Meta({ icon, label, value }: { icon?: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-0.5 text-sm font-medium text-foreground break-words">{value}</div>
    </div>
  );
}