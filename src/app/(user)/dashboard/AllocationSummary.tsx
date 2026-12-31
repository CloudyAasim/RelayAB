"use client";

import { useLocale, useT } from "@/components/i18n/I18nProvider";
import { AllowedModelsSummary } from "@/components/models/AllowedModelsSummary";
import { ProgressBar, type ProgressTone } from "@/components/ui/ProgressBar";
import { formatCredits, formatCreditsExact, formatNumber, formatNumberExact, exactTitle } from "@/lib/utils";
import type { ModelGroup } from "@/lib/admin/model-groups";
import { ArrowRight, ListChecks } from "lucide-react";
import Link from "next/link";

interface Props {
  quotaType: "credits" | "tokens";
  quotaLimit: number;
  quotaUsed: number;
  /** `null` = every model; `[]` = none. */
  allowedModels: string[] | null;
  /** The catalogue's kinds, so the whitelist can be shown grouped by kind. */
  modelGroups: ModelGroup[];
  /** Whether the account has any authorised plan; decides the zero-balance next step. */
  hasPlans?: boolean;
}

/**
 * Balance and the allowed-models figure on one band.
 *
 * They were separate bordered panels, which on a phone put two 84-pixel boxes
 * between the balance and the key list — answers to "how much can I spend, and
 * with what" stacked vertically, each mostly whitespace. The active-key count
 * was dropped from this band as redundant with the key list directly below.
 */
export function AllocationSummary({
  quotaType,
  quotaLimit,
  quotaUsed,
  allowedModels,
  modelGroups,
  hasPlans = true,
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
    <section className="rounded-lg border border-border bg-card p-3 sm:p-4" aria-label={t("dashboard.pool.title")}>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
            <span>{t("dashboard.pool.title")}</span>
            {exhausted && (
              <span className="rounded-sm border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 font-sans text-xs font-medium normal-case tracking-normal text-destructive">
                {t("dashboard.pool.exhausted")}
              </span>
            )}
          </div>
          <div
            className="mt-1.5 break-words text-xl font-semibold tabular-nums leading-none tracking-tight text-foreground sm:text-2xl"
            title={neverGranted ? undefined : exactTitle(balance.shown, balance.full)}
          >
            {neverGranted ? t("dashboard.pool.none") : balance.shown}
            {!neverGranted && (
              <span className="ml-2 font-sans text-sm font-normal text-muted-foreground">{unitLabel}</span>
            )}
          </div>
          {!neverGranted && (
            <div
              className="mt-1.5 break-words text-xs text-muted-foreground"
              title={
                !exactTitle(used.shown, used.full)
                  ? undefined
                  : t("dashboard.pool.used", { used: `${used.full} ${unitLabel}` })
              }
            >
              {t("dashboard.pool.used", { used: `${used.shown} ${unitLabel}` })}
            </div>
          )}
          {(neverGranted || exhausted) &&
            (hasPlans ? (
              <Link
                href="/dashboard/plans"
                className="mt-1.5 inline-flex items-center gap-1 rounded-sm text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                {t("dashboard.pool.viewPlans")}
                <ArrowRight className="h-3 w-3" aria-hidden />
              </Link>
            ) : (
              // No authorised plan: sending the reader to an empty plans page
              // answers nothing. Say who can grant the balance instead.
              <p className="mt-1.5 text-xs text-muted-foreground">{t("dashboard.pool.contactAdmin")}</p>
            ))}
        </div>

        <Meta
          icon={<ListChecks className="h-3.5 w-3.5" aria-hidden />}
          label={t("dashboard.allocation.modelWhitelist")}
          value={<AllowedModelsSummary allowedModels={allowedModels} groups={modelGroups} align="start" />}
        />
      </div>

      {!neverGranted && (
        <div className="mt-3 flex items-center gap-3">
          <ProgressBar pct={pct} tone={barTone} className="flex-1" />
          <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
            {Math.round(pct)}%
          </span>
        </div>
      )}
    </section>
  );
}

function Meta({ icon, label, value }: { icon?: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0 sm:max-w-xs sm:text-right">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground sm:justify-end">
        {icon}
        {label}
      </div>
      <div className="mt-1 break-words text-sm font-medium text-foreground">{value}</div>
    </div>
  );
}
