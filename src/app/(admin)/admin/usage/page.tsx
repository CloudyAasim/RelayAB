import Link from "next/link";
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
import {
  UsageAccountSummary,
  type AccountFigure,
} from "@/components/usage/UsageAccountSummary";
import { UsageWebSearchCard } from "@/components/usage/UsageWebSearchCard";
import { UsageBarChart } from "@/components/usage/UsageBarChart";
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
  sumSummaries,
  metricValue,
  usagePace,
  type UsageGrain,
  type UsageGroupRow,
  type UsageMetric,
  type UsageSummary,
} from "@/lib/usage/report";
import { timezoneLabelKey, timezoneOffsetMinutes } from "@/lib/timezone";
import {
  loadUsageReportCached,
  sumAllTimeCached,
  type UsageReport,
} from "@/lib/usage/load";
import { assistantKeyLabel } from "@/lib/assistant-key-label";
import { formatUserIdentity } from "@/lib/user-identity";
import { formatCredits, formatNumber } from "@/lib/utils";
import { Activity, Coins, Image as ImageIcon, KeyRound, Package, Users } from "lucide-react";

export const dynamic = "force-dynamic";

const BASE_PATH = "/admin/usage";

/**
 * `plan` is a scope, not a separate page.
 *
 * Relay credits and plan usage are two ledgers — a plan call is paid for
 * upstream and never deducted from a relay balance — but they answer the same
 * question about two different sets of keys, so they share one screen: the same
 * range picker, the same chart, the same breakdown. A second page duplicated
 * all of that and drifted from the first the moment either changed.
 */
type Scope = "all" | "key" | "model" | "plan";
type Group = "user" | "key" | "model";

type Plan = Awaited<ReturnType<typeof listPlans>>[number];
type Pace = ReturnType<typeof usagePace>;

interface PlanSection {
  plan: Plan;
  keyCount: number;
  report: UsageReport | null;
  rows: UsageBreakdownRow[];
  pace: Pace | null;
  grain: UsageGrain;
}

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
  const requestedScope = first(sp.scope);
  const scope: Scope =
    requestedScope === "key" || requestedScope === "model" || requestedScope === "plan"
      ? requestedScope
      : "all";
  // Plan usage is not billed by this relay, so the credits figure is zero on
  // every row and bar there; the ranking metric is one of the vendor's own
  // counts. The tab is hidden in that scope, but a URL can still carry it.
  const requestedMetric = parseUsageMetric(
    first(sp.metric),
    scope === "plan" ? "tokens" : undefined,
  );
  const metric: UsageMetric =
    scope === "plan" && requestedMetric === "credits" ? "tokens" : requestedMetric;
  const group = parseGroup(first(sp.group));

  const [{ t }, allKeys, userPage, universeIds, plans] = await Promise.all([
    getT(),
    // One load serves both ledgers: the ordinary picker takes the keys with no
    // plan, the plan sections take the rest, grouped by their plan id.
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

  const requestedKeyId = first(sp.keyId);
  const requestedModel = first(sp.model);
  const effectiveKeyId =
    scope === "key"
      ? ordinaryKeys.find((key) => key.id === requestedKeyId)?.id ?? ordinaryKeys[0]?.id
      : undefined;
  const effectiveModel = scope === "model" ? requestedModel : undefined;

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
  const headers = {
    item: t("usage.table.item"),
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
      sublabel: key.planId
        ? `${userLabel(key.userId)} · ${key.keyPrefix}`
        : key.keyPrefix,
    };
  };

  let report: UsageReport | null = null;
  let modelOptionRows: UsageGroupRow[] = [];
  let planSections: PlanSection[] = [];

  if (scope === "plan") {
    planSections = await Promise.all(
      plans.map(async (plan) => {
        const planKeys = allKeys.filter((key) => key.planId === plan.id);
        const keyCountByUser = new Map<string, number>();
        for (const key of planKeys) {
          keyCountByUser.set(key.userId, (keyCountByUser.get(key.userId) ?? 0) + 1);
        }

        if (planKeys.length === 0) {
          return {
            plan,
            keyCount: 0,
            report: null,
            rows: [],
            pace: null,
            grain: range.grain,
          };
        }

        const planReport = await loadUsageReportCached({
          keyIds: planKeys.map((key) => key.id),
          tzOffsetMinutes,
          range,
          includeUsers: true,
        });
        const sourceRows =
          group === "user"
            ? planReport.byUser
            : group === "model"
              ? planReport.byModel
              : planReport.byKey;

        return {
          plan,
          keyCount: planKeys.length,
          report: planReport,
          rows: sortByMetric(
            sourceRows.map((row) => labelRow(row, { keyCountByUser })),
            metric,
          ),
          pace: usagePace(planReport.series, metric),
          grain: planReport.range.grain,
        };
      }),
    );
  } else if (scope === "key" && effectiveKeyId) {
    report = await loadUsageReportCached({
      keyIds: [effectiveKeyId],
      tzOffsetMinutes: tzOffsetMinutes,
      range,
      includeUsers: true,
    });
    modelOptionRows = report.byModel;
  } else if (scope === "model" && effectiveModel) {
    const universeReport = await loadUsageReportCached({
      keyIds: universeIds,
      tzOffsetMinutes: tzOffsetMinutes,
      range,
      includeUsers: true,
    });
    report = await loadUsageReportCached({
      keyIds: universeIds,
      tzOffsetMinutes: tzOffsetMinutes,
      range,
      model: effectiveModel,
      includeUsers: true,
    });
    modelOptionRows = universeReport.byModel;
  } else {
    report = await loadUsageReportCached({
      keyIds: universeIds,
      tzOffsetMinutes: tzOffsetMinutes,
      range,
      includeUsers: true,
    });
    modelOptionRows = report.byModel;
  }

  const lifetime = scope === "plan" ? null : await sumAllTimeCached(universeIds);

  const pace = report ? usagePace(report.series, metric) : null;
  const sourceRows = report
    ? group === "user"
      ? report.byUser
      : group === "model"
        ? report.byModel
        : report.byKey
    : [];
  const rows: UsageBreakdownRow[] = sortByMetric(sourceRows.map((row) => labelRow(row)), metric);

  const planKeyCount = planSections.reduce((sum, section) => sum + section.keyCount, 0);
  const planTotal = sumSummaries(
    planSections
      .map((section) => section.report?.summary)
      .filter((summary): summary is UsageSummary => summary != null),
  );

  const figures: AccountFigure[] =
    scope === "plan"
      ? [
          {
            label: t("usage.table.tokens"),
            value: formatNumber(planTotal.totalTokens),
            hint: `${formatNumber(planTotal.requests)} ${labels.requests}`,
            icon: <Coins className="h-4 w-4" />,
            tone: "primary",
          },
          {
            label: t("usage.table.requests"),
            value: formatNumber(planTotal.requests),
            icon: <Activity className="h-4 w-4" />,
            tone: "neutral",
          },
          {
            label: t("admin.planUsage.keys"),
            value: formatNumber(planKeyCount),
            hint: `${formatNumber(plans.length)} ${t("nav.plans")}`,
            icon: <KeyRound className="h-4 w-4" />,
            tone: "neutral",
          },
          ...(planTotal.images > 0
            ? [
                {
                  label: t("usage.stat.images"),
                  value: formatNumber(planTotal.images),
                  icon: <ImageIcon className="h-4 w-4" />,
                  tone: "success" as const,
                },
              ]
            : []),
        ]
      : [
          {
            label: t("usage.stat.used"),
            value: formatCredits(lifetime?.creditsUsed ?? 0),
            hint: `${formatNumber(lifetime?.totalTokens ?? 0)} ${labels.tokens}`,
            icon: <Coins className="h-4 w-4" />,
            tone: "orange",
          },
          {
            label: t("admin.stat.users"),
            value: formatNumber(users.length),
            icon: <Users className="h-4 w-4" />,
            tone: "primary",
          },
          {
            label: t("usage.stat.activeKeys"),
            value: formatNumber(ordinaryKeys.filter((key) => key.enabled).length),
            icon: <KeyRound className="h-4 w-4" />,
            tone: "neutral",
          },
        ];

  const groupOptions: Array<{ value: string; label: string }> = [
    { value: "user", label: t("usage.breakdown.byUser") },
    { value: "key", label: t("usage.breakdown.byKey") },
    { value: "model", label: t("usage.breakdown.byModel") },
  ];
  const scopeParams: Record<string, string | undefined> =
    scope === "key"
      ? { scope: "key", keyId: effectiveKeyId }
      : scope === "model"
        ? { scope: "model", model: effectiveModel }
        : { scope };
  // A custom window has to survive tab clicks, and it lives in the URL as
  // `from`/`to` rather than as a `range` value.
  const rangeParams =
    range.key === "custom" ? { from: fromParam, to: toParam } : {};

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("usage.title")}</SectionPageLayout.Title>
      <SectionPageLayout.Description>
        {scope === "plan" ? t("admin.planUsage.desc") : t("usage.description")}
      </SectionPageLayout.Description>
      <SectionPageLayout.Content>
        <p className="mb-4 text-xs text-muted-foreground">
          {t("usage.tzNote", { zone: t(timezoneLabelKey(me.timezone)) })}
        </p>

        <UsageAccountSummary figures={figures} />

        <Card className="mb-4 space-y-3 sm:mb-6">
          <UsageScopePicker
            basePath={BASE_PATH}
            params={{ range: range.key, ...rangeParams, metric, group }}
            scope={scope}
            keyId={effectiveKeyId}
            model={effectiveModel}
            keys={ordinaryKeys.map((key) => ({
              value: key.id,
              // The assistant's own credential carries a stored marker, and it
              // is translated on the way to the screen.
              label: `${userLabel(key.userId)} · ${assistantKeyLabel(key.label, t)} · ${key.keyPrefix}`,
            }))}
            models={modelOptionRows.map((row) => ({ value: row.id, label: row.id }))}
            labels={{
              scope: t("usage.scope.label"),
              all: t("usage.scope.all"),
              key: t("usage.scope.key"),
              model: t("usage.scope.model"),
              plan: t("usage.scope.plan"),
              keyPlaceholder: t("usage.scope.keyPlaceholder"),
              modelPlaceholder: t("usage.scope.modelPlaceholder"),
              apply: t("usage.scope.apply"),
            }}
          />
          <div className="border-t border-border pt-3">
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
          </div>
          <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6">
            <UsageViewTabs
              basePath={BASE_PATH}
              params={{ ...scopeParams, range: range.key, ...rangeParams, group }}
              param="metric"
              active={metric}
              label={t("usage.view.metric")}
              options={
                scope === "plan"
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
            <Link
              href={`${BASE_PATH}?reset=1`}
              className="text-xs text-muted-foreground hover:text-foreground hover:underline"
            >
              {t("usage.viewReset")}
            </Link>
          </div>
        </Card>

        {scope === "plan" ? (
          planSections.length === 0 ? (
            <EmptyState
              icon={<Package className="h-5 w-5" />}
              title={t("admin.planUsage.empty")}
              description={t("admin.planUsage.emptyDesc")}
            />
          ) : (
            <div className="space-y-4 sm:space-y-6">
              {planSections.map(({ plan, keyCount, report: planReport, rows: planRows, pace: planPace, grain }) => (
                // The plans list deep-links to `#plan-<id>`; the anchor has to
                // keep working now that this lives inside the usage screen.
                <div key={plan.id} id={`plan-${plan.id}`} className="scroll-mt-24">
                  <Card padded={false}>
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border px-4 py-3">
                      <h2 className="font-medium">{plan.name}</h2>
                      <span className="text-xs text-muted-foreground">
                        {plan.enabled ? t("admin.planUsage.enabled") : t("admin.planUsage.disabled")}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {t("admin.planUsage.keys")}: {formatNumber(keyCount)}
                      </span>
                      {planReport && (
                        // Both numbers carry a label. The token count used to
                        // be bare, so the header read "0 · 请求次数: 0" — a
                        // number whose meaning depended on the active metric.
                        <span className="ml-auto font-mono text-xs text-muted-foreground">
                          {t("admin.planUsage.total")}:{" "}
                          {formatUsageMetric(planReport.summary.totalTokens, "tokens")} ·{" "}
                          {t("admin.planUsage.requests")}: {formatNumber(planReport.summary.requests)}
                        </span>
                      )}
                    </div>
                    {planReport ? (
                      <>
                        <div className="px-4 pb-3 pt-4">
                          <UsageBarChart
                            points={planReport.series}
                            grain={grain}
                            metric={metric}
                            metricLabel={metricLabel}
                            summary={planReport.summary}
                            labels={labels}
                            paceLabel={t("usage.chart.average", {
                              unit: t(
                                grain === "hour" ? "usage.chart.grainHour" : "usage.chart.grainDay",
                              ),
                              value: formatUsageMetric(planPace?.average ?? 0, metric),
                              peak: formatUsageMetric(planPace?.peak ?? 0, metric),
                            })}
                            emptyLabel={t("admin.planUsage.noUsage")}
                            hideCredits
                          />
                        </div>
                        <UsageBreakdownTable
                          rows={planRows}
                          emptyLabel={t("admin.planUsage.noUsage")}
                          headers={{
                            ...headers,
                            item:
                              group === "key"
                                ? t("usage.table.key")
                                : t("admin.planUsage.user"),
                          }}
                          emphasis={metric}
                          shareOf={metric}
                          totalLabel={t("usage.table.total")}
                          hideCredits
                        />
                      </>
                    ) : (
                      <p className="px-4 py-6 text-center text-sm text-muted-foreground">
                        {t("admin.planUsage.noKeys")}
                      </p>
                    )}
                  </Card>
                </div>
              ))}
            </div>
          )
        ) : (
          <>
            <Card className="mt-4 sm:mt-6">
              <CardHeader title={t("usage.chart.title")} description={rangeLabel} />
              <UsageBarChart
                points={report?.series ?? []}
                grain={range.grain}
                metric={metric}
                metricLabel={metricLabel}
                summary={report?.summary}
                labels={labels}
                paceLabel={t("usage.chart.average", {
                  unit: t(range.grain === "hour" ? "usage.chart.grainHour" : "usage.chart.grainDay"),
                  value: formatUsageMetric(pace?.average ?? 0, metric),
                  peak: formatUsageMetric(pace?.peak ?? 0, metric),
                })}
                emptyLabel={t("usage.empty")}
              />
            </Card>

            <div className="mt-4 sm:mt-6">
              <UsageWebSearchCard
                summary={report?.webSearch.summary ?? EMPTY_USAGE_SUMMARY}
                totalCredits={report?.summary.creditsUsed ?? 0}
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
            </div>

            <Card className="mt-4 sm:mt-6">
              <CardHeader title={t("usage.breakdown.title")} description={rangeLabel} />
              <UsageBreakdownTable
                rows={rows}
                headers={headers}
                emphasis={metric}
                shareOf={metric}
                totalLabel={t("usage.table.total")}
                emptyLabel={t("usage.empty")}
              />
            </Card>
          </>
        )}
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
