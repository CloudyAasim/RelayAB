/**
 * Admin → plan usage.
 *
 * Every plan, every account that holds a key for it, and what the vendor said
 * the calls cost. These figures come from the upstream's own `usage` field and
 * are never deducted from a relay balance — a plan is paid for upstream, so this
 * page and the credits page deliberately report different things.
 *
 * It is built on the same report machinery as the usage page — `resolveRange`,
 * `loadUsageReportCached`, `UsageBarChart`, `UsageBreakdownTable` — rather than
 * a second, simpler table of its own: the two pages answer the same question
 * about two different sets of keys, and a hand-rolled duplicate drifts from the
 * real one the first time either is changed.
 */
import Link from "next/link";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/session";
import { listAllApiKeys } from "@/lib/db/keys";
import { listPlans } from "@/lib/db/plans";
import { listUsers } from "@/lib/db/users";
import { getT } from "@/lib/i18n/server";
import { SectionPageLayout } from "@/components/layouts";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Table";
import {
  UsageAccountSummary,
  type AccountFigure,
} from "@/components/usage/UsageAccountSummary";
import { UsageBarChart } from "@/components/usage/UsageBarChart";
import {
  UsageBreakdownTable,
  type UsageBreakdownRow,
} from "@/components/usage/UsageBreakdownTable";
import { UsageRangePicker } from "@/components/usage/UsageRangePicker";
import { UsageViewTabs } from "@/components/usage/UsageViewTabs";
import {
  formatUsageMetric,
  parseUsageMetric,
  resolveRange,
  sortByMetric,
  sumSummaries,
  usagePace,
  type UsageGrain,
  type UsageMetric,
  type UsageSummary,
} from "@/lib/usage/report";
import { loadUsageReportCached, type UsageReport } from "@/lib/usage/load";
import { timezoneLabelKey, timezoneOffsetMinutes } from "@/lib/timezone";
import { assistantKeyLabel } from "@/lib/assistant-key-label";
import { formatUserIdentity } from "@/lib/user-identity";
import { formatNumber } from "@/lib/utils";
import { Activity, Coins, Image as ImageIcon, KeyRound, Package } from "lucide-react";

export const dynamic = "force-dynamic";

const BASE_PATH = "/admin/plan-usage";

type Group = "user" | "key";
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
  return value === "key" ? "key" : "user";
}

interface PlanUsagePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdminPlanUsagePage({ searchParams }: PlanUsagePageProps) {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (me.role !== "admin") redirect("/dashboard");

  const tzOffsetMinutes = timezoneOffsetMinutes(me.timezone);
  const sp = await searchParams;
  const first = (value: string | string[] | undefined) =>
    typeof value === "string" ? value : undefined;

  const fromParam = first(sp.from);
  const toParam = first(sp.to);
  const range = resolveRange({
    key: first(sp.range),
    from: fromParam,
    to: toParam,
    tzOffsetMinutes,
  });
  // Plan usage is not billed by this relay, so the credits figure is zero on
  // every row and bar; the ranking metric is one of the vendor's own counts.
  const requestedMetric = parseUsageMetric(first(sp.metric), "tokens");
  const metric: UsageMetric = requestedMetric === "credits" ? "tokens" : requestedMetric;
  const group = parseGroup(first(sp.group));

  const [{ t }, plans, keys, userPage] = await Promise.all([
    getT(),
    listPlans(),
    listAllApiKeys(),
    listUsers({ limit: 200 }),
  ]);

  const userLabel = (userId: string): string => {
    const user = userPage.users.find((u) => u.id === userId);
    return user ? formatUserIdentity(user.username, user.displayName) : userId;
  };
  const keyById = new Map(keys.map((key) => [key.id, key]));

  const labels = {
    credits: t("usage.table.credits"),
    tokens: t("usage.table.tokens"),
    requests: t("usage.table.requests"),
    images: t("usage.table.images"),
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

  const tableHeaders = {
    item: group === "key" ? t("usage.table.key") : t("admin.planUsage.user"),
    requests: t("usage.table.requests"),
    tokens: t("usage.table.tokens"),
    credits: t("usage.table.credits"),
    images: t("usage.table.images"),
    share: t("usage.table.share"),
    total: t("usage.table.total"),
    actions: t("usage.table.actions"),
  };

  const sections: PlanSection[] = await Promise.all(
    plans.map(async (plan) => {
      const planKeys = keys.filter((key) => key.planId === plan.id);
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

      const report = await loadUsageReportCached({
        keyIds: planKeys.map((key) => key.id),
        tzOffsetMinutes,
        range,
        includeUsers: true,
      });

      const sourceRows = group === "key" ? report.byKey : report.byUser;
      const rows = sortByMetric(
        sourceRows.map((row) => {
          if (group === "key") {
            const key = keyById.get(row.id);
            return key
              ? {
                  ...row,
                  label: assistantKeyLabel(key.label, t),
                  sublabel: `${userLabel(key.userId)} · ${key.keyPrefix}`,
                }
              : { ...row, label: t("usage.table.removedKey") };
          }
          return {
            ...row,
            label: userLabel(row.id),
            sublabel: t("admin.planUsage.keyCount", {
              count: keyCountByUser.get(row.id) ?? 0,
            }),
          };
        }),
        metric,
      );

      return {
        plan,
        keyCount: planKeys.length,
        report,
        rows,
        pace: usagePace(report.series, metric),
        grain: report.range.grain,
      };
    }),
  );

  const total = sumSummaries(
    sections
      .map((section) => section.report?.summary)
      .filter((summary): summary is UsageSummary => summary != null),
  );
  const planKeyCount = sections.reduce((sum, section) => sum + section.keyCount, 0);

  const figures: AccountFigure[] = [
    {
      label: t("usage.table.tokens"),
      value: formatNumber(total.totalTokens),
      hint: `${formatNumber(total.requests)} ${labels.requests}`,
      icon: <Coins className="h-4 w-4" />,
      tone: "primary",
    },
    {
      label: t("usage.table.requests"),
      value: formatNumber(total.requests),
      icon: <Activity className="h-4 w-4" />,
      tone: "neutral",
    },
    {
      label: t("admin.planUsage.keys"),
      value: formatNumber(planKeyCount),
      hint: `${formatNumber(plans.length)} ${t("admin.planUsage.title")}`,
      icon: <KeyRound className="h-4 w-4" />,
      tone: "neutral",
    },
  ];
  if (total.images > 0) {
    figures.push({
      label: t("usage.stat.images"),
      value: formatNumber(total.images),
      icon: <ImageIcon className="h-4 w-4" />,
      tone: "success",
    });
  }

  const rangeParams = range.key === "custom" ? { from: fromParam, to: toParam } : {};
  const metricLabel = t(`usage.table.${metric}`);

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("admin.planUsage.title")}</SectionPageLayout.Title>
      <SectionPageLayout.Description>
        {t("admin.planUsage.desc")}
      </SectionPageLayout.Description>
      <SectionPageLayout.Content>
        <p className="mb-4 text-xs text-muted-foreground">
          {t("usage.tzNote", { zone: t(timezoneLabelKey(me.timezone)) })}
        </p>

        <UsageAccountSummary figures={figures} />

        <Card className="mb-4 space-y-3 sm:mb-6">
          <UsageRangePicker
            basePath={BASE_PATH}
            params={{ metric, group }}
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
          <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6">
            <UsageViewTabs
              basePath={BASE_PATH}
              params={{ range: range.key, ...rangeParams, group }}
              param="metric"
              active={metric}
              label={t("usage.view.metric")}
              options={[
                { value: "tokens", label: labels.tokens },
                { value: "requests", label: labels.requests },
                { value: "images", label: labels.images },
              ]}
            />
            <UsageViewTabs
              basePath={BASE_PATH}
              params={{ range: range.key, ...rangeParams, metric }}
              param="group"
              active={group}
              label={t("usage.group.label")}
              options={[
                { value: "user", label: t("usage.breakdown.byUser") },
                { value: "key", label: t("usage.breakdown.byKey") },
              ]}
            />
            <Link
              href={`${BASE_PATH}?reset=1`}
              className="text-xs text-muted-foreground hover:text-foreground hover:underline"
            >
              {t("usage.viewReset")}
            </Link>
          </div>
        </Card>

        {sections.length === 0 ? (
          <EmptyState
            icon={<Package className="h-5 w-5" />}
            title={t("admin.planUsage.empty")}
            description={t("admin.planUsage.emptyDesc")}
          />
        ) : (
          <div className="space-y-4 sm:space-y-6">
            {sections.map(({ plan, keyCount, report, rows, pace, grain }) => (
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
                    {report && (
                      // Both numbers carry a label. The token count used to be
                      // bare, so the header read "0 · 请求次数: 0" — a number
                      // whose meaning depended on which metric tab was active.
                      <span className="ml-auto font-mono text-xs text-muted-foreground">
                        {t("admin.planUsage.total")}:{" "}
                        {formatUsageMetric(report.summary.totalTokens, "tokens")} ·{" "}
                        {t("admin.planUsage.requests")}: {formatNumber(report.summary.requests)}
                      </span>
                    )}
                  </div>
                  {report ? (
                    <>
                      <div className="px-4 pb-3 pt-4">
                        <UsageBarChart
                          points={report.series}
                          grain={grain}
                          metric={metric}
                          metricLabel={metricLabel}
                          summary={report.summary}
                          labels={labels}
                          paceLabel={t("usage.chart.average", {
                            unit: t(
                              grain === "hour" ? "usage.chart.grainHour" : "usage.chart.grainDay",
                            ),
                            value: formatUsageMetric(pace?.average ?? 0, metric),
                            peak: formatUsageMetric(pace?.peak ?? 0, metric),
                          })}
                          emptyLabel={t("admin.planUsage.noUsage")}
                          hideCredits
                        />
                      </div>
                      <UsageBreakdownTable
                        rows={rows}
                        emptyLabel={t("admin.planUsage.noUsage")}
                        headers={tableHeaders}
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
        )}
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
