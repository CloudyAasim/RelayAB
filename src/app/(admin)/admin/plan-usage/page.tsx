/**
 * Admin → plan usage.
 *
 * Every plan, every account that holds a key for it, and what the vendor said
 * the calls cost. These figures come from the upstream's own `usage` field and
 * are never deducted from a relay balance — a plan is paid for upstream, so this
 * page and the credits page deliberately report different things.
 *
 * It is built on the same report machinery as the usage page — `resolveRange`,
 * `loadUsageReportCached`, `UsageBreakdownTable` — rather than a second, simpler
 * table of its own: the two pages answer the same question about two different
 * sets of keys, and a hand-rolled duplicate drifts from the real one the first
 * time either is changed.
 */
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
  UsageBreakdownTable,
  type UsageBreakdownRow,
} from "@/components/usage/UsageBreakdownTable";
import { UsageViewTabs } from "@/components/usage/UsageViewTabs";
import {
  formatUsageMetric,
  resolveRange,
  sortByMetric,
  type UsageMetric,
} from "@/lib/usage/report";
import { loadUsageReportCached } from "@/lib/usage/load";
import { timezoneLabelKey, timezoneOffsetMinutes } from "@/lib/timezone";
import { formatUserIdentity } from "@/lib/user-identity";
import { formatNumber } from "@/lib/utils";
import { Package } from "lucide-react";

const BASE_PATH = "/admin/plan-usage";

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

  const range = resolveRange({ key: first(sp.range), tzOffsetMinutes });
  // Plan usage is not billed by this relay, so the credits column would always
  // read zero; the ranking metric is the vendor's token count.
  const metric: UsageMetric = "tokens";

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

  const rangeOptions = [
    { value: "today", label: t("usage.range.today") },
    { value: "7d", label: t("usage.range.7d") },
    { value: "30d", label: t("usage.range.30d") },
    { value: "all", label: t("usage.range.all") },
  ];

  const tableHeaders = {
    item: t("admin.planUsage.user"),
    requests: t("usage.table.requests"),
    tokens: t("usage.table.tokens"),
    credits: t("usage.table.credits"),
    images: t("usage.table.images"),
    actions: t("usage.table.actions"),
  };

  const sections = await Promise.all(
    plans.map(async (plan) => {
      const planKeys = keys.filter((k) => k.planId === plan.id);
      const keyCountByUser = new Map<string, number>();
      for (const key of planKeys) {
        keyCountByUser.set(key.userId, (keyCountByUser.get(key.userId) ?? 0) + 1);
      }

      const report =
        planKeys.length > 0
          ? await loadUsageReportCached({
              keyIds: planKeys.map((k) => k.id),
              tzOffsetMinutes,
              range,
              includeUsers: true,
            })
          : null;

      const rows: UsageBreakdownRow[] = report
        ? sortByMetric(
            report.byUser.map((row) => ({
              ...row,
              label: userLabel(row.id),
              sublabel: t("admin.planUsage.keyCount", {
                count: keyCountByUser.get(row.id) ?? 0,
              }),
            })),
            metric,
          )
        : [];

      return { plan, report, rows };
    }),
  );

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("admin.planUsage.title")}</SectionPageLayout.Title>
      <SectionPageLayout.Description>
        {t("admin.planUsage.desc")}
      </SectionPageLayout.Description>
      <SectionPageLayout.Content>
        <p className="mb-2 text-xs text-muted-foreground">
          {t("usage.tzNote", { zone: t(timezoneLabelKey(me.timezone)) })}
        </p>

        <Card className="mb-4 sm:mb-6">
          <UsageViewTabs
            basePath={BASE_PATH}
            params={{}}
            param="range"
            active={range.key}
            label={t("usage.range.label")}
            options={rangeOptions}
          />
        </Card>

        {sections.length === 0 ? (
          <EmptyState
            icon={<Package className="h-5 w-5" />}
            title={t("admin.planUsage.empty")}
            description={t("admin.planUsage.emptyDesc")}
          />
        ) : (
          <div className="space-y-6">
            {sections.map(({ plan, report, rows }) => (
              <div key={plan.id} id={`plan-${plan.id}`} className="scroll-mt-24">
              <Card>
                <div className="flex flex-wrap items-baseline gap-2 border-b border-border px-4 py-3">
                  <h2 className="font-medium">{plan.name}</h2>
                  <span className="text-xs text-muted-foreground">
                    {plan.enabled ? t("admin.planUsage.enabled") : t("admin.planUsage.disabled")}
                  </span>
                  {report && (
                    // Both numbers carry a label. The token count used to be
                    // bare, so the header read "0 · 请求次数: 0" — a number
                    // whose meaning depended on which metric tab was active.
                    <span className="ml-auto font-mono text-xs text-muted-foreground">
                      {t("admin.planUsage.total")}:{" "}
                      {formatUsageMetric(report.summary.totalTokens, metric)} ·{" "}
                      {t("admin.planUsage.requests")}: {formatNumber(report.summary.requests)}
                    </span>
                  )}
                </div>
                {report ? (
                  <UsageBreakdownTable
                    rows={rows}
                    emptyLabel={t("admin.planUsage.noUsage")}
                    headers={tableHeaders}
                    emphasis={metric}
                  />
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
