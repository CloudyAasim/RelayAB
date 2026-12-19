import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/session";
import { listAllApiKeys, listAllApiKeyIdsForUsage } from "@/lib/db/keys";
import { listPlans } from "@/lib/db/plans";
import { listUsers } from "@/lib/db/users";
import { getT } from "@/lib/i18n/server";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Table";
import { SectionPageLayout } from "@/components/layouts";
import { UsageScopePicker } from "@/components/usage/UsageScopePicker";
import { UsageRangePicker } from "@/components/usage/UsageRangePicker";
import { UsageViewTabs } from "@/components/usage/UsageViewTabs";
import { UsageFilterReset } from "@/components/usage/UsageFilterControls";
import {
  UsageAccountSummary,
  type AccountFigure,
} from "@/components/usage/UsageAccountSummary";
import { UsageWebSearchCard } from "@/components/usage/UsageWebSearchCard";
import { UsageBarChart } from "@/components/usage/UsageBarChart";
import { UsageHeroPanel } from "@/components/usage/UsageHeroPanel";
import { UsageHeatmap } from "@/components/usage/UsageHeatmap";
import {
  UsageBreakdownTable,
  type UsageBreakdownRow,
} from "@/components/usage/UsageBreakdownTable";
import {
  EMPTY_USAGE_SUMMARY,
  parseUsageMetric,
  resolveRange,
  sortByMetric,
  formatUsageMetric,
  usagePace,
  type UsageGroupRow,
  type UsageMetric,
} from "@/lib/usage/report";
import { timezoneOffsetMinutes } from "@/lib/timezone";
import {
  loadUsageReportCached,
  sumAllTimeCached,
  type UsageReport,
} from "@/lib/usage/load";
import { assistantKeyLabel } from "@/lib/assistant-key-label";
import { formatUserIdentity } from "@/lib/user-identity";
import {
  formatCredits,
  formatCreditsExact,
  formatNumber,
  formatNumberExact,
} from "@/lib/utils";
import { Activity, Coins, Image as ImageIcon, KeyRound, Package, Users } from "lucide-react";

export const dynamic = "force-dynamic";

const BASE_PATH = "/admin/usage";

/**
 * Two ledgers, one screen.
 *
 * Relay credits and plan usage are two ledgers — a plan call is paid for
 * upstream and never deducted from a relay balance — but they answer the same
 * question about two different sets of keys, so they share one screen: the same
 * range picker, the same chart, the same breakdown. `billing` picks the ledger;
 * `scope` narrows it to one key or one model.
 */
type Billing = "usage" | "plan";
type Scope = "all" | "key" | "model";
type Group = "user" | "key" | "model";

function parseGroup(value: string | undefined): Group {
  return value === "key" || value === "model" || value === "user" ? value : "user";
}

interface UsagePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdminUsagePage({ searchParams }: UsagePageProps) {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (me.role !== "admin") redirect("/dashboard");

  // Bucket everything in the admin's own display timezone.
  const tzOffsetMinutes = timezoneOffsetMinutes(me.timezone);

  const sp = await searchParams;
  const first = (value: string | string[] | undefined) =>
    typeof value === "string" ? value : undefined;

  // `from`/`to` only matter for a custom window, but passing them through
  // unconditionally is harmless: `normalizeRangeKey` prefers a valid preset
  // key over stray bounds, so `?range=7d&from=...` stays a 7-day view.
  const fromParam = first(sp.from);
  const toParam = first(sp.to);
  const range = resolveRange({
    key: first(sp.range),
    from: fromParam,
    to: toParam,
    tzOffsetMinutes: tzOffsetMinutes,
  });
  // `?scope=plan` predates the tier split; bookmarks and the old standalone
  // page still use it, so it maps onto the plan ledger instead of 404ing.
  const legacyPlanScope = first(sp.scope) === "plan";
  const billing: Billing =
    first(sp.billing) === "plan" || legacyPlanScope ? "plan" : "usage";
  const requestedScope = first(sp.scope);
  const scope: Scope =
    !legacyPlanScope && (requestedScope === "key" || requestedScope === "model")
      ? requestedScope
      : "all";
  // Plan usage is not billed by this relay, so the credits figure is zero on
  // every row and bar there; the ranking metric is one of the vendor's own
  // counts. The tab is hidden for that ledger, but a URL can still carry it.
  const requestedMetric = parseUsageMetric(
    first(sp.metric),
    billing === "plan" ? "tokens" : undefined,
  );
  const metric: UsageMetric =
    billing === "plan" && requestedMetric === "credits" ? "tokens" : requestedMetric;
  const group = parseGroup(first(sp.group));

  const [{ t, locale }, allKeys, userPage, universeIds, plans] = await Promise.all([
    getT(),
    listAllApiKeys(),
    listUsers({ limit: 200 }),
    // The report's universe, not the picker's: a key deleted after it was
    // charged keeps its ledger rows, so reading ids from `allKeys` alone made
    // the deployment's totals smaller than the balances they sum. Plan keys
    // are excluded here on purpose — they are never charged relay credits.
    listAllApiKeyIdsForUsage(),
    listPlans(),
  ]);
  const users = userPage.users;
  const ordinaryKeys = allKeys.filter((key) => !key.planId);
  const planKeys = allKeys.filter((key) => key.planId);

  const ledgerKeys = billing === "plan" ? planKeys : ordinaryKeys;
  const ledgerKeyIds =
    billing === "plan" ? planKeys.map((key) => key.id) : universeIds;

  const requestedKeyId = first(sp.keyId);
  const requestedModel = first(sp.model);
  const effectiveKeyId =
    scope === "key"
      ? ledgerKeys.find((key) => key.id === requestedKeyId)?.id ?? ledgerKeys[0]?.id
      : undefined;
  // Resolved below, once the ledger's own model list is known: a model carried
  // in from the other ledger (or from a stale bookmark) has no rows here.
  let effectiveModel = scope === "model" ? requestedModel : undefined;

  const userLabel = (id: string) => {
    const user = users.find((candidate) => candidate.id === id);
    return user ? formatUserIdentity(user.username, user.displayName) : id;
  };
  const keyById = new Map(allKeys.map((key) => [key.id, key]));

  const labels = {
    credits: t("usage.table.credits"),
    tokens: t("usage.table.tokens"),
    requests: t("usage.table.requests"),
    images: t("usage.table.images"),
  };
  const metricLabel = t(`usage.table.${metric}`);
  // The plan ledger has no credits column at all, so its item header names
  // whatever the rows actually are; the relay ledger keeps its generic header.
  const headers = {
    item:
      billing === "plan"
        ? group === "key"
          ? t("usage.table.key")
          : group === "model"
            ? t("usage.table.model")
            : t("admin.planUsage.user")
        : t("usage.table.item"),
    requests: t("usage.table.requests"),
    tokens: t("usage.table.tokens"),
    credits: t("usage.table.credits"),
    images: t("usage.table.images"),
    share: t("usage.table.share"),
    total: t("usage.table.total"),
    actions: t("usage.table.actions"),
  };
  const rangeOptions = [
    { value: "today", label: t("usage.range.today") },
    { value: "7d", label: t("usage.range.7d") },
    { value: "30d", label: t("usage.range.30d") },
    { value: "90d", label: t("usage.range.90d") },
    { value: "all", label: t("usage.range.all") },
  ];
  const rangeLabel =
    range.key === "custom"
      ? fromParam || toParam
        ? `${fromParam ?? "…"} – ${toParam ?? "…"}`
        : t("usage.range.custom")
      : rangeOptions.find((option) => option.value === range.key)?.label ?? range.key;

  /** Label one breakdown row for the active scope and group. */
  const labelRow = (row: UsageGroupRow, extra?: { keyCountByUser?: Map<string, number> }) => {
    if (group === "user") {
      const count = extra?.keyCountByUser?.get(row.id);
      return {
        ...row,
        label: userLabel(row.id),
        sublabel: count != null ? t("admin.planUsage.keyCount", { count }) : undefined,
      };
    }
    if (group === "model") return { ...row, label: row.id };
    const key = keyById.get(row.id);
    if (!key) return { ...row, label: t("usage.table.removedKey") };
    return {
      ...row,
      label: assistantKeyLabel(key.label, t),
      // A plan key is usually picked among many, so the owner belongs on the
      // second line; on the ordinary page the key itself is enough.
      sublabel: key.planId ? userLabel(key.userId) : undefined,
    };
  };

  let report: UsageReport | null = null;
  let modelOptionRows: UsageGroupRow[] = [];

  if (ledgerKeyIds.length > 0) {
    if (scope === "key" && effectiveKeyId) {
      report = await loadUsageReportCached({
        keyIds: [effectiveKeyId],
        tzOffsetMinutes,
        range,
        includeUsers: true,
      });
      modelOptionRows = report.byModel;
    } else if (scope === "model") {
      // The picker still has to offer every model in the ledger, so the
      // unfiltered report is loaded once alongside the narrowed one.
      const universeReport = await loadUsageReportCached({
        keyIds: ledgerKeyIds,
        tzOffsetMinutes,
        range,
        includeUsers: true,
      });
      modelOptionRows = universeReport.byModel;
      // A model from the other ledger, or a stale bookmark, may have no rows
      // here. Falling back to the ledger's first model keeps "by model" actually
      // filtered instead of silently charting the whole ledger.
      effectiveModel = modelOptionRows.some((row) => row.id === effectiveModel)
        ? effectiveModel
        : modelOptionRows[0]?.id;
      report = effectiveModel
        ? await loadUsageReportCached({
            keyIds: ledgerKeyIds,
            tzOffsetMinutes,
            range,
            model: effectiveModel,
            includeUsers: true,
          })
        : universeReport;
    } else {
      report = await loadUsageReportCached({
        keyIds: ledgerKeyIds,
        tzOffsetMinutes,
        range,
        includeUsers: true,
      });
      modelOptionRows = report.byModel;
    }
  }

  const lifetime = billing === "plan" ? null : await sumAllTimeCached(universeIds);

  const pace = report ? usagePace(report.series, metric) : null;
  const scopeLabel =
    scope === "all"
      ? t("usage.scope.all")
      : scope === "key"
        ? (() => {
            const key = ledgerKeys.find((item) => item.id === effectiveKeyId);
            return key
              ? `${userLabel(key.userId)} · ${assistantKeyLabel(key.label, t)}`
              : t("usage.scope.key");
          })()
        : effectiveModel ?? t("usage.scope.model");
  const sourceRows = report
    ? group === "user"
      ? report.byUser
      : group === "model"
        ? report.byModel
        : report.byKey
    : [];
  const rows: UsageBreakdownRow[] = sortByMetric(sourceRows.map((row) => labelRow(row)), metric);

  const planSummary = report?.summary ?? EMPTY_USAGE_SUMMARY;
  const figures: AccountFigure[] =
    billing === "plan"
      ? [
          {
            label: t("usage.table.tokens"),
            value: formatNumber(planSummary.totalTokens, locale),
            exact: formatNumberExact(planSummary.totalTokens),
            hint: `${formatNumber(planSummary.requests, locale)} ${labels.requests}`,
            icon: <Coins className="h-4 w-4" />,
            tone: "primary",
          },
          {
            label: t("usage.table.requests"),
            value: formatNumber(planSummary.requests, locale),
            exact: formatNumberExact(planSummary.requests),
            icon: <Activity className="h-4 w-4" />,
            tone: "neutral",
          },
          {
            label: t("admin.planUsage.keys"),
            value: formatNumber(planKeys.length, locale),
            hint: `${formatNumber(plans.length, locale)} ${t("nav.plans")}`,
            icon: <KeyRound className="h-4 w-4" />,
            tone: "neutral",
          },
          ...(planSummary.images > 0
            ? [
                {
                  label: t("usage.stat.images"),
                  value: formatNumber(planSummary.images, locale),
                  exact: formatNumberExact(planSummary.images),
                  icon: <ImageIcon className="h-4 w-4" />,
                  tone: "success" as const,
                },
              ]
            : []),
        ]
      : [
          {
            label: t("usage.stat.used"),
            value: formatCredits(lifetime?.creditsUsed ?? 0, locale),
            exact: formatCreditsExact(lifetime?.creditsUsed ?? 0),
            hint: `${formatNumber(lifetime?.totalTokens ?? 0, locale)} ${labels.tokens}`,
            icon: <Coins className="h-4 w-4" />,
            tone: "orange",
          },
          {
            label: t("admin.stat.users"),
            value: formatNumber(users.length, locale),
            icon: <Users className="h-4 w-4" />,
            tone: "primary",
          },
          {
            label: t("usage.stat.activeKeys"),
            value: formatNumber(ordinaryKeys.filter((key) => key.enabled).length, locale),
            icon: <KeyRound className="h-4 w-4" />,
            tone: "neutral",
          },
        ];

  const groupOptions: Array<{ value: string; label: string }> = [
    { value: "user", label: t("usage.breakdown.byUser") },
    { value: "key", label: t("usage.breakdown.byKey") },
    { value: "model", label: t("usage.breakdown.byModel") },
  ];
  // Every control below rebuilds the whole query, so the ledger has to travel
  // with the scope or switching tabs would silently drop back to pay-as-you-go.
  const ledgerParam = billing === "plan" ? { billing: "plan" } : {};
  const scopeParams: Record<string, string | undefined> = {
    ...ledgerParam,
    ...(scope === "key"
      ? { scope: "key" as const, keyId: effectiveKeyId }
      : scope === "model"
        ? { scope: "model" as const, model: effectiveModel }
        : { scope }),
  };
  // A custom window has to survive tab clicks, and it lives in the URL as
  // `from`/`to` rather than as a `range` value.
  const rangeParams =
    range.key === "custom" ? { from: fromParam, to: toParam } : {};

  const hideCredits = billing === "plan";
  const emptyLabel = billing === "plan" ? t("admin.planUsage.noUsage") : t("usage.empty");
  const showEmptyLedger = billing === "plan" && planKeys.length === 0;

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("usage.title")}</SectionPageLayout.Title>
      {/*
        Only the plan ledger needs a sentence: it is the one whose numbers are
        not deducted from the relay balance. The ordinary ledger's paragraph was
        a caveat about lag that the page itself already showed by not pretending
        to be real-time, and a timezone note the picker and the range label
        already carry.
      */}
      <SectionPageLayout.Description>
        {billing === "plan" ? t("admin.planUsage.desc") : null}
      </SectionPageLayout.Description>
      <SectionPageLayout.Content>
        {/*
          One rhythm, like the dashboard: three titled sections, each answering
          one question — what the account holds, which slice of it the controls
          narrow to, and what that slice did. The headings matter because the
          figures above the filters never move when the pickers do; without a
          rule between them, the summary read as though it answered to them too.
        */}
        <div className="space-y-3">
          <section>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              {t("usage.section.overview")}
            </h2>
            <div className="mt-3">
              <UsageAccountSummary figures={figures} />
            </div>
          </section>

          <section>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              {t("usage.section.filters")}
            </h2>
            {/*
              Four labelled rows, one decision each, so the controls share a left
              edge and a 32px baseline instead of wrapping into ragged strips of
              different widths. The reset link rides in the top-right corner on
              wide screens and drops below the rows when there is no room.
            */}
            <Card padded={false} className="mt-3 p-3 sm:p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2">
                  <UsageScopePicker
                    basePath={BASE_PATH}
                    params={{ range: range.key, ...rangeParams, metric, group }}
                    billing={billing}
                    scope={scope}
                    keyId={effectiveKeyId}
                    model={effectiveModel}
                    keys={ledgerKeys.map((key) => ({
                      value: key.id,
                      // The assistant's own credential carries a stored marker, and it
                      // is translated on the way to the screen.
                      label: `${userLabel(key.userId)} · ${assistantKeyLabel(key.label, t)}`,
                    }))}
                    models={modelOptionRows.map((row) => ({ value: row.id, label: row.id }))}
                    labels={{
                      scope: t("usage.scope.label"),
                      all: t("usage.scope.all"),
                      key: t("usage.scope.key"),
                      model: t("usage.scope.model"),
                      usage: t("usage.billing.usage"),
                      plan: t("usage.billing.plan"),
                      keyPlaceholder: t("usage.scope.keyPlaceholder"),
                      modelPlaceholder: t("usage.scope.modelPlaceholder"),
                      apply: t("usage.scope.apply"),
                    }}
                  />
                  <UsageRangePicker
                    basePath={BASE_PATH}
                    params={{ ...scopeParams, metric, group }}
                    active={range.key}
                    from={fromParam}
                    to={toParam}
                    labels={{
                      label: t("usage.range.label"),
                      today: t("usage.range.today"),
                      d7: t("usage.range.7d"),
                      d30: t("usage.range.30d"),
                      d90: t("usage.range.90d"),
                      all: t("usage.range.all"),
                      custom: t("usage.range.custom"),
                      from: t("usage.range.from"),
                      to: t("usage.range.to"),
                      apply: t("usage.range.apply"),
                    }}
                  />
                  <UsageViewTabs
                    basePath={BASE_PATH}
                    params={{ ...scopeParams, range: range.key, ...rangeParams, group }}
                    param="metric"
                    active={metric}
                    label={t("usage.view.metric")}
                    options={
                      hideCredits
                        ? [
                            { value: "tokens", label: labels.tokens },
                            { value: "requests", label: labels.requests },
                            { value: "images", label: labels.images },
                          ]
                        : [
                            { value: "credits", label: labels.credits },
                            { value: "tokens", label: labels.tokens },
                            { value: "requests", label: labels.requests },
                            { value: "images", label: labels.images },
                          ]
                    }
                  />
                  <UsageViewTabs
                    basePath={BASE_PATH}
                    params={{ ...scopeParams, range: range.key, ...rangeParams, metric }}
                    param="group"
                    active={group}
                    label={t("usage.group.label")}
                    options={groupOptions}
                  />
                </div>
                <UsageFilterReset href={`${BASE_PATH}?reset=1`} label={t("usage.viewReset")} />
              </div>
            </Card>
          </section>

          <section>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              {t("usage.section.results")}
            </h2>
            <div className="mt-3 space-y-3">
              {showEmptyLedger ? (
                <EmptyState
                  icon={<Package className="h-5 w-5" />}
                  title={t("admin.planUsage.empty")}
                  description={t("admin.planUsage.emptyDesc")}
                />
              ) : (
                <>
                  {report ? (
                    <>
                      <UsageHeroPanel
                        summary={report.summary}
                        metric={metric}
                        metricLabel={metricLabel}
                        locale={locale}
                        contextLabel={`${scopeLabel} · ${rangeLabel}`}
                        shareRows={rows}
                        hideCredits={hideCredits}
                      />
                      <Card>
                        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                          <div className="min-w-0">
                            <div className="mb-2 flex items-baseline justify-between gap-3">
                              <h3 className="text-sm font-semibold tracking-tight text-foreground">
                                {t("usage.chart.title")}
                              </h3>
                              <span className="text-xs text-muted-foreground">{rangeLabel}</span>
                            </div>
                            <UsageBarChart
                              points={report.series}
                              grain={range.grain}
                              metric={metric}
                              metricLabel={metricLabel}
                              summary={report.summary}
                              labels={labels}
                              paceLabel={t("usage.chart.average", {
                                unit: t(
                                  range.grain === "hour"
                                    ? "usage.chart.grainHour"
                                    : "usage.chart.grainDay",
                                ),
                                value: formatUsageMetric(pace?.average ?? 0, metric, locale),
                                peak: formatUsageMetric(pace?.peak ?? 0, metric, locale),
                              })}
                              emptyLabel={emptyLabel}
                              hideCredits={hideCredits}
                            />
                          </div>
                          <div className="min-w-0 border-t border-border pt-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
                            <UsageHeatmap
                              points={report.series}
                              grain={range.grain}
                              metric={metric}
                              metricLabel={metricLabel}
                              locale={locale}
                            />
                          </div>
                        </div>
                      </Card>
                    </>
                  ) : (
                    <Card>
                      <p className="py-4 text-center text-xs text-muted-foreground">
                        {emptyLabel}
                      </p>
                    </Card>
                  )}

                  {/* Web search is billed by the relay, so it belongs to that
                      ledger only; a plan key never produces these rows. */}
                  {billing === "usage" && (
                    <UsageWebSearchCard
                      summary={report?.webSearch.summary ?? EMPTY_USAGE_SUMMARY}
                      totalCredits={report?.summary.creditsUsed ?? 0}
                      locale={locale}
                      labels={{
                        title: t("usage.webSearch.title"),
                        description: t("usage.webSearch.description"),
                        calls: t("usage.webSearch.calls"),
                        credits: t("usage.webSearch.credits"),
                        share: t("usage.webSearch.share"),
                        empty: t("usage.webSearch.empty"),
                        subsetHint: t("usage.webSearch.subsetHint"),
                      }}
                    />
                  )}

                  <Card>
                    <CardHeader title={t("usage.breakdown.title")} description={rangeLabel} />
                    <UsageBreakdownTable
                      rows={rows}
                      locale={locale}
                      headers={headers}
                      emphasis={metric}
                      shareOf={metric}
                      totalLabel={t("usage.table.total")}
                      emptyLabel={emptyLabel}
                      hideCredits={hideCredits}
                    />
                  </Card>
                </>
              )}
            </div>
          </section>
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
