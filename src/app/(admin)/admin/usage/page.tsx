import Link from "next/link";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/session";
import { listAllApiKeys, listAllApiKeyIdsForUsage } from "@/lib/db/keys";
import { listUsers } from "@/lib/db/users";
import { getT } from "@/lib/i18n/server";
import { Card, CardHeader } from "@/components/ui/Card";
import { SectionPageLayout } from "@/components/layouts";
import { UsageScopePicker } from "@/components/usage/UsageScopePicker";
import { UsageRangePicker } from "@/components/usage/UsageRangePicker";
import { UsageViewTabs } from "@/components/usage/UsageViewTabs";
import { UsageAccountSummary } from "@/components/usage/UsageAccountSummary";
import { UsageWebSearchCard } from "@/components/usage/UsageWebSearchCard";
import { UsageBarChart } from "@/components/usage/UsageBarChart";
import {
  UsageBreakdownTable,
  type UsageBreakdownRow,
} from "@/components/usage/UsageBreakdownTable";
import {
  parseUsageMetric,
  resolveRange,
  sortByMetric,
  formatUsageMetric,
  metricValue,
  usagePace,
  type UsageGroupRow,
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
import { Coins, KeyRound, Users } from "lucide-react";

export const dynamic = "force-dynamic";

const BASE_PATH = "/admin/usage";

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
  const metric = parseUsageMetric(first(sp.metric));
  const group = parseGroup(first(sp.group));
  const requestedScope = first(sp.scope);
  const scope: Scope =
    requestedScope === "key" || requestedScope === "model" ? requestedScope : "all";

  const [{ t }, allKeys, userPage, universeIds] = await Promise.all([
    getT(),
    listAllApiKeys({ excludePlanKeys: true }),
    listUsers({ limit: 200 }),
    // The report's universe, not the picker's: a key deleted after it was
    // charged keeps its ledger rows, so reading ids from `allKeys` alone made
    // the deployment's totals smaller than the balances they sum.
    listAllApiKeyIdsForUsage(),
  ]);
  const users = userPage.users;

  const requestedKeyId = first(sp.keyId);
  const requestedModel = first(sp.model);
  const effectiveKeyId =
    scope === "key"
      ? allKeys.find((key) => key.id === requestedKeyId)?.id ?? allKeys[0]?.id
      : undefined;
  const effectiveModel = scope === "model" ? requestedModel : undefined;

  let report: UsageReport;
  let modelOptionRows: UsageGroupRow[];

  if (scope === "key" && effectiveKeyId) {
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

  const lifetime = await sumAllTimeCached(universeIds);

  const userLabel = (id: string) => {
    const user = users.find((candidate) => candidate.id === id);
    return user ? formatUserIdentity(user.username, user.displayName) : id;
  };
  const keyById = new Map(allKeys.map((key) => [key.id, key]));

  /** The pace over the selected range: the average per bucket, and the peak. */
  const pace = usagePace(report.series, metric);

  const labels = {
    credits: t("usage.table.credits"),
    tokens: t("usage.table.tokens"),
    requests: t("usage.table.requests"),
    images: t("usage.table.images"),
  };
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

  const sourceRows =
    group === "user" ? report.byUser : group === "model" ? report.byModel : report.byKey;
  const rows: UsageBreakdownRow[] = sortByMetric(
    sourceRows.map((row) => {
      if (group === "user") return { ...row, label: userLabel(row.id) };
      if (group === "model") return { ...row, label: row.id };
      const key = keyById.get(row.id);
      // The assistant credential's label is stored in Chinese (it is minted
      // before anyone knows who will read it), so the detail rows need the same
      // translation the scope picker above already applies.
      if (key) return { ...row, label: assistantKeyLabel(key.label, t), sublabel: key.keyPrefix };
      return { ...row, label: t("usage.table.removedKey") };
    }),
    metric,
  );

  const metricLabel = t(`usage.table.${metric}`);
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
        : { scope: "all" };
  // A custom window has to survive tab clicks, and it lives in the URL as
  // `from`/`to` rather than as a `range` value.
  const rangeParams =
    range.key === "custom" ? { from: fromParam, to: toParam } : {};

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("usage.title")}</SectionPageLayout.Title>
      <SectionPageLayout.Description>{t("usage.description")}</SectionPageLayout.Description>
      <SectionPageLayout.Content>
        <p className="mb-4 text-xs text-muted-foreground">
          {t("usage.tzNote", { zone: t(timezoneLabelKey(me.timezone)) })}
        </p>

        <UsageAccountSummary
          figures={[
            {
              label: t("usage.stat.used"),
              value: formatCredits(lifetime.creditsUsed),
              hint: `${formatNumber(lifetime.totalTokens)} ${labels.tokens}`,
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
              value: formatNumber(allKeys.filter((key) => key.enabled).length),
              icon: <KeyRound className="h-4 w-4" />,
              tone: "neutral",
            },
          ]}
        />

        <Card className="mb-4 space-y-3 sm:mb-6">
          <UsageScopePicker
            basePath={BASE_PATH}
            params={{ range: range.key, ...rangeParams, metric, group }}
            scope={scope}
            keyId={effectiveKeyId}
            model={effectiveModel}
            keys={allKeys.map((key) => ({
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
              options={[
                { value: "credits", label: labels.credits },
                { value: "tokens", label: labels.tokens },
                { value: "requests", label: labels.requests },
                { value: "images", label: labels.images },
              ]}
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

        <Card className="mt-4 sm:mt-6">
          <CardHeader title={t("usage.chart.title")} description={rangeLabel} />
          <UsageBarChart
            points={report.series}
            grain={range.grain}
            metric={metric}
            metricLabel={metricLabel}
            summary={report.summary}
            labels={labels}
            paceLabel={t("usage.chart.average", {
              unit: t(range.grain === "hour" ? "usage.chart.grainHour" : "usage.chart.grainDay"),
              value: formatUsageMetric(pace.average, metric),
              peak: formatUsageMetric(pace.peak, metric),
            })}
            emptyLabel={t("usage.empty")}
          />
        </Card>

        <div className="mt-4 sm:mt-6">
          <UsageWebSearchCard
            summary={report.webSearch.summary}
            totalCredits={report.summary.creditsUsed}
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
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
