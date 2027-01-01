import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/session";
import { timezoneOffsetMinutes } from "@/lib/timezone";
import { getT } from "@/lib/i18n/server";
import { listApiKeyIdsForUsage } from "@/lib/db/keys";
import { getAssistantCredential } from "@/lib/db/assistant-keys";
import { ASSISTANT_KEY_LABEL, assistantKeyLabel } from "@/lib/assistant-key-label";
import { cachedListApiKeysByUser } from "@/lib/db/data-cache";
import { SectionPageLayout } from "@/components/layouts";
import { UsageScopePicker } from "@/components/usage/UsageScopePicker";
import { UsageRangePicker } from "@/components/usage/UsageRangePicker";
import { UsageFilterReset } from "@/components/usage/UsageFilterControls";
import { UsageViewTabs } from "@/components/usage/UsageViewTabs";
import { UsageWebSearchCard } from "@/components/usage/UsageWebSearchCard";
import { UsageReportView } from "@/components/usage/UsageReportView";
import { UsageFilterToggle } from "@/components/usage/UsageFilterToggle";
import { UsageCollapsiblePanel } from "@/components/usage/UsageCollapsiblePanel";
import {
  UsageBreakdownTable,
  type UsageBreakdownRow,
} from "@/components/usage/UsageBreakdownTable";
import {
  parseUsageMetric,
  resolveRange,
  sortByMetric,
  type UsageGroupRow,
} from "@/lib/usage/report";
import { loadHeatmapSeriesCached, loadUsageReportCached, type UsageReport } from "@/lib/usage/load";

export const dynamic = "force-dynamic";

const BASE_PATH = "/dashboard/usage";

type Scope = "all" | "key" | "model";

interface DashboardUsagePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function DashboardUsagePage({ searchParams }: DashboardUsagePageProps) {
  const sessionUser = await getCurrentUser();
  if (!sessionUser) redirect("/login");

  const tzOffsetMinutes = timezoneOffsetMinutes(sessionUser.timezone);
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
  const metric = parseUsageMetric(first(sp.metric));
  const group = first(sp.group) === "model" ? "model" : "key";
  const requestedScope = first(sp.scope);
  const scope: Scope =
    requestedScope === "key" || requestedScope === "model" ? requestedScope : "all";

  const [{ t, locale }, keyPage, usageKeyIds, assistantCredential] = await Promise.all([
    getT(),
    cachedListApiKeysByUser(sessionUser.id, 200),
    listApiKeyIdsForUsage(sessionUser.id),
    getAssistantCredential(sessionUser.id),
  ]);
  const keys = keyPage.keys;
  const assistantKeyId = assistantCredential?.apiKeyId;
  const universeIds = usageKeyIds;

  const requestedKeyId = first(sp.keyId);
  const requestedModel = first(sp.model);
  const effectiveKeyId =
    scope === "key"
      ? keys.find((key) => key.id === requestedKeyId)?.id ?? keys[0]?.id
      : undefined;
  let effectiveModel = scope === "model" ? requestedModel : undefined;

  let report: UsageReport;
  let modelOptionRows: UsageGroupRow[];

  if (scope === "key" && effectiveKeyId) {
    report = await loadUsageReportCached({
      keyIds: [effectiveKeyId],
      tzOffsetMinutes,
      range,
    });
    modelOptionRows = report.byModel;
  } else if (scope === "model") {
    const universeReport = await loadUsageReportCached({
      keyIds: universeIds,
      tzOffsetMinutes,
      range,
    });
    modelOptionRows = universeReport.byModel;
    effectiveModel = modelOptionRows.some((row) => row.id === effectiveModel)
      ? effectiveModel
      : modelOptionRows[0]?.id;
    report = effectiveModel
      ? await loadUsageReportCached({
          keyIds: universeIds,
          tzOffsetMinutes,
          range,
          model: effectiveModel,
        })
      : universeReport;
  } else {
    report = await loadUsageReportCached({
      keyIds: universeIds,
      tzOffsetMinutes,
      range,
    });
    modelOptionRows = report.byModel;
  }

  const heatmapPoints = await loadHeatmapSeriesCached({
    keyIds: scope === "key" && effectiveKeyId ? [effectiveKeyId] : universeIds,
    tzOffsetMinutes,
    model: scope === "model" ? effectiveModel : undefined,
  });

  const scopeLabel =
    scope === "all"
      ? t("usage.scope.all")
      : scope === "key"
        ? keys.find((key) => key.id === effectiveKeyId)?.label ?? t("usage.scope.key")
        : effectiveModel ?? t("usage.scope.model");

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
        ? `${fromParam ?? "\u2026"} \u2013 ${toParam ?? "\u2026"}`
        : t("usage.range.custom")
      : rangeOptions.find((option) => option.value === range.key)?.label ?? range.key;

  const sourceRows = group === "model" ? report.byModel : report.byKey;
  const assistantRowLabel = assistantKeyLabel(ASSISTANT_KEY_LABEL, t);
  const rows: UsageBreakdownRow[] = sortByMetric(
    sourceRows.map((row) => {
      if (group === "model") return { ...row, label: row.id };
      const key = keys.find((candidate) => candidate.id === row.id);
      if (key) return { ...row, label: key.label };
      if (row.id === assistantKeyId) return { ...row, label: assistantRowLabel };
      return { ...row, label: t("usage.table.removedKey") };
    }),
    metric,
  );

  const metricLabel = t(`usage.table.${metric}`);
  const hasUsage = report.summary.requests > 0;
  const scopeParams: Record<string, string | undefined> =
    scope === "key"
      ? { scope: "key", keyId: effectiveKeyId }
      : scope === "model"
        ? { scope: "model", model: effectiveModel }
        : { scope: "all" };
  const rangeParams = range.key === "custom" ? { from: fromParam, to: toParam } : {};

  return (
    <SectionPageLayout headerInline>
      <SectionPageLayout.Title>{t("usage.title")}</SectionPageLayout.Title>
      <SectionPageLayout.Content>
        <div className="space-y-8">
          <section aria-labelledby="dashboard-usage-heading">
            <h3 id="dashboard-usage-heading" className="sr-only">
              {t("usage.title")}
            </h3>
            <div className="space-y-4">
              <div className="border-y border-border py-3">
                <UsageFilterToggle
                  label={t("usage.filters.title")}
                  summary={[
                    scopeLabel,
                    rangeLabel,
                    metricLabel,
                    group === "model" ? t("usage.breakdown.byModel") : t("usage.breakdown.byKey"),
                  ].join(" · ")}
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                    <div className="flex w-full min-w-0 flex-1 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-2">
                      <UsageScopePicker
                        basePath={BASE_PATH}
                        params={{ range: range.key, ...rangeParams, metric, group }}
                        scope={scope}
                        keyId={effectiveKeyId}
                        model={effectiveModel}
                        keys={keys.map((key) => ({ value: key.id, label: key.label }))}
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
                        options={[
                          { value: "key", label: t("usage.breakdown.byKey") },
                          { value: "model", label: t("usage.breakdown.byModel") },
                        ]}
                      />
                    </div>
                    <UsageFilterReset href={`${BASE_PATH}?reset=1`} label={t("usage.viewReset")} />
                  </div>
                </UsageFilterToggle>
              </div>

              {!hasUsage ? (
                <p className="py-10 text-center text-sm text-muted-foreground">{t("usage.empty")}</p>
              ) : (
                <UsageReportView
                  summary={report.summary}
                  points={report.series}
                  grain={range.grain}
                  metric={metric}
                  metricLabel={metricLabel}
                  locale={locale}
                  contextLabel={scope === "all" ? rangeLabel : `${scopeLabel} · ${rangeLabel}`}
                  rangeLabel={rangeLabel}
                  shareRows={rows}
                  heatmapPoints={heatmapPoints}
                />
              )}

              {report.webSearch.summary.requests > 0 && (
                <UsageWebSearchCard
                  summary={report.webSearch.summary}
                  totalCredits={report.summary.creditsUsed}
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

              {rows.length > 0 && (
                <UsageCollapsiblePanel title={t("usage.breakdown.title")} meta={rangeLabel}>
                  <UsageBreakdownTable
                    rows={rows}
                    locale={locale}
                    headers={headers}
                    emphasis={metric}
                    shareOf={metric}
                    totalLabel={t("usage.table.total")}
                    emptyLabel={t("usage.empty")}
                  />
                </UsageCollapsiblePanel>
              )}
            </div>
          </section>
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
