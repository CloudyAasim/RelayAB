import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/session";
import { Card, StatCard, CardHeader } from "@/components/ui/Card";
import { KeyStatusBadge } from "@/components/keys/KeyStatusBadge";
import {
  Table,
  THead,
  TBody,
  TR,
  TH,
  TD,
} from "@/components/ui/Table";
import {
  formatCredits,
  formatCreditsExact,
  formatNumber,
  formatNumberExact,
  formatDate,
  cn,
} from "@/lib/utils";
import { timezoneToIana, timezoneOffsetMinutes } from "@/lib/timezone";
import { getT } from "@/lib/i18n/server";
import { listProviders } from "@/lib/db/providers";
import { listMediaProviders } from "@/lib/db/media-providers";
import { groupModelsByKind, type ModelGroup } from "@/lib/admin/model-groups";
import { listApiKeyIdsForUsage } from "@/lib/db/keys";
import { getAssistantCredential } from "@/lib/db/assistant-keys";
import { ASSISTANT_KEY_LABEL, assistantKeyLabel } from "@/lib/assistant-key-label";
import { SectionPageLayout } from "@/components/layouts";
import { UsageScopePicker } from "@/components/usage/UsageScopePicker";
import { UsageRangePicker } from "@/components/usage/UsageRangePicker";
import { UsageFilterReset } from "@/components/usage/UsageFilterControls";
import { UsageViewTabs } from "@/components/usage/UsageViewTabs";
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
  cacheHitRate,
  formatUsageMetric,
  usagePace,
  type UsageGroupRow,
} from "@/lib/usage/report";
import { loadUsageReportCached, type UsageReport } from "@/lib/usage/load";
import {
  CreateKeyButton,
  type UserAllocation,
} from "./CreateKeyButton";
import { UserKeyActions } from "./UserKeyActions";
import { AssistantKeyActions } from "./AssistantKeyActions";
import { AssistantCredentialPrompt } from "./AssistantCredentialPrompt";
import { AllocationSummary } from "./AllocationSummary";
import { Coins, Activity, Database, Sparkles } from "lucide-react";
import {
  cachedGetUserById,
  cachedListApiKeysByUser,
  cachedAggregateByUser,
} from "@/lib/db/data-cache";

export const dynamic = "force-dynamic";

const BASE_PATH = "/dashboard";

type Scope = "all" | "key" | "model";

interface DashboardPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * The whole account in one page: allocation, keys, and usage.
 *
 * "How much have I left?", "which keys do I have?" and "where did it go?" are
 * asked one after another about the same account, so they are answered on the
 * same screen. The usage view used to live at `/dashboard/usage`, which meant
 * opening a second page to answer the question the balance panel had just
 * raised.
 */
export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const sessionUser = await getCurrentUser();
  if (!sessionUser) redirect("/login");

  // Usage buckets in the reader's own display timezone; everything else on the
  // page formats dates with the same zone.
  const timeZone = timezoneToIana(sessionUser.timezone);
  const tzOffsetMinutes = timezoneOffsetMinutes(sessionUser.timezone);

  const sp = await searchParams;
  const first = (value: string | string[] | undefined) =>
    typeof value === "string" ? value : undefined;

  // `from`/`to` only matter for a custom window, but passing them through
  // unconditionally is harmless: a valid preset key wins over stray bounds.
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

  const [{ t, locale }, fullUser, keyPage, usageKeyIds, assistantCredential] = await Promise.all([
    getT(),
    cachedGetUserById(sessionUser.id),
    cachedListApiKeysByUser(sessionUser.id, 200),
    listApiKeyIdsForUsage(sessionUser.id),
    getAssistantCredential(sessionUser.id),
  ]);
  const keys = keyPage.keys;
  // Lifetime totals are reported over the same universe as the usage section
  // below, not over `keys`. That list is the management view and deliberately
  // omits the assistant credential, so aggregating it put two figures on one
  // screen that disagreed about the same account: the panel showed a balance
  // the assistant had already spent, and the "used" tile beside it did not
  // include the spending that lowered it.
  const agg = await cachedAggregateByUser(usageKeyIds);
  const assistantKeyId = assistantCredential?.apiKeyId;
  const assistantCredentialUsable = Boolean(
    assistantCredential?.enabled && assistantCredential.key.enabled,
  );

  // The whitelist is shown grouped by kind, which needs the catalogue. An
  // account on "every model" has no list to group, so it skips the query
  // entirely rather than paying for two provider reads it will not render.
  let modelGroups: ModelGroup[] = [];
  if (fullUser && fullUser.allowedModels !== null && fullUser.allowedModels.length > 0) {
    const [providers, mediaProviders] = await Promise.all([
      listProviders({ enabledOnly: true }),
      listMediaProviders({ enabledOnly: true }),
    ]);
    modelGroups = groupModelsByKind(providers, mediaProviders);
  }

  const allocation: UserAllocation | null = fullUser
    ? {
        maxActiveKeys: fullUser.maxActiveKeys,
        activeKeyCount: keys.filter((k) => k.enabled).length,
        allowedModels: fullUser.allowedModels,
      }
    : null;

  /**
   * The scope picker offers the keys this person can actually use. The report
   * covers every key their balance can be charged through — the assistant
   * credential included, because `settleUsage` draws its calls from the same
   * pool. Deriving both from one list is what left the assistant's spending
   * taken from the balance and absent from the page that reports the balance.
   */
  const universeIds = usageKeyIds;

  const requestedKeyId = first(sp.keyId);
  const requestedModel = first(sp.model);
  const effectiveKeyId =
    scope === "key"
      ? keys.find((key) => key.id === requestedKeyId)?.id ?? keys[0]?.id
      : undefined;
  // Resolved below, once the report's own model list is known: a model carried
  // in from a stale bookmark has no rows here.
  let effectiveModel = scope === "model" ? requestedModel : undefined;

  let report: UsageReport;
  let modelOptionRows: UsageGroupRow[];

  if (scope === "key" && effectiveKeyId) {
    report = await loadUsageReportCached({
      keyIds: [effectiveKeyId],
      tzOffsetMinutes: tzOffsetMinutes,
      range,
    });
    modelOptionRows = report.byModel;
  } else if (scope === "model") {
    // The picker still has to offer every model in the report, so the
    // unfiltered report is loaded once alongside the narrowed one.
    const universeReport = await loadUsageReportCached({
      keyIds: universeIds,
      tzOffsetMinutes: tzOffsetMinutes,
      range,
    });
    modelOptionRows = universeReport.byModel;
    // A stale bookmark may point at a model with no rows in this window.
    // Falling back to the first model keeps "by model" actually filtered
    // instead of silently charting every model the account used.
    effectiveModel = modelOptionRows.some((row) => row.id === effectiveModel)
      ? effectiveModel
      : modelOptionRows[0]?.id;
    report = effectiveModel
      ? await loadUsageReportCached({
          keyIds: universeIds,
          tzOffsetMinutes: tzOffsetMinutes,
          range,
          model: effectiveModel,
        })
      : universeReport;
  } else {
    report = await loadUsageReportCached({
      keyIds: universeIds,
      tzOffsetMinutes: tzOffsetMinutes,
      range,
    });
    modelOptionRows = report.byModel;
  }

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
  // A custom window lives in the URL as `from`/`to` rather than as a `range`
  // value, so its label is derived from the bounds and it rides along in every
  // filter link via `rangeParams` below.
  const rangeLabel =
    range.key === "custom"
      ? fromParam || toParam
        ? `${fromParam ?? "…"} – ${toParam ?? "…"}`
        : t("usage.range.custom")
      : rangeOptions.find((option) => option.value === range.key)?.label ?? range.key;

  const sourceRows = group === "model" ? report.byModel : report.byKey;
  /*
    Every row the report contains gets a name here. Three kinds can appear:
    a key from `keys`; the assistant credential, which is a real key but absent
    from `keys` by design; and the id of a key that has since been deleted —
    rotation included — whose spending is still in the ledger. Only the first
    has a label to read, so the other two fell back to a uuid, which reads as a
    row belonging to somebody else rather than as one of the reader's own calls.
  */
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
  /** Whether the selected window has anything to chart or break down at all. */
  const hasUsage = report.summary.requests > 0;
  const scopeParams: Record<string, string | undefined> =
    scope === "key"
      ? { scope: "key", keyId: effectiveKeyId }
      : scope === "model"
        ? { scope: "model", model: effectiveModel }
        : { scope: "all" };
  // A custom window has to survive tab and scope clicks, and it lives in the
  // URL as `from`/`to` rather than as a `range` value.
  const rangeParams = range.key === "custom" ? { from: fromParam, to: toParam } : {};

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>
        {t("dashboard.welcome", { name: fullUser?.displayName ?? sessionUser.username })}
      </SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <CreateKeyButton allocation={allocation} />
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        {/*
          One rhythm for the whole page: every block below is a section of its
          own, separated by the same 12px, so the page reads as a stack of
          titled cards rather than as a pile of boxes that happen to touch.
        */}
        <div className="space-y-3">
          {/* The assistant credential is the one setup step a new account
              cannot find from inside the key table, so it is said in words at
              the top of the page until it is switched on. */}
          {!assistantCredentialUsable && (
            <AssistantCredentialPrompt initialNeeds />
          )}

          {/*
            Balance, spend and the whitelist come from one panel. The usage page
            used to repeat the balance and the active-key count in its own
            summary card, and the dashboard repeated the count again as a stat
            tile — the same three facts, three times, on one screen.
          */}
          {fullUser && (
            <AllocationSummary
              quotaType={fullUser.quotaType}
              quotaLimit={fullUser.quotaLimit}
              quotaUsed={fullUser.quotaUsed}
              allowedModels={fullUser.allowedModels}
              modelGroups={modelGroups}
              maxActiveKeys={fullUser.maxActiveKeys}
              activeKeyCount={keys.filter((k) => k.enabled).length}
            />
          )}

          {/*
            Lifetime totals only: the balance above is the quota figure, so a
            "keys" tile and a second "used" tile would restate the panel.
          */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            {/* The tile shows the compact form; `exact` carries the full
                figure, because a total that reads 「4.62亿」 must still be
                inspectable down to the digit. */}
            <StatCard
              label={t("dashboard.stat.tokensUsed")}
              value={formatNumber(agg.totalTokens, locale)}
              exact={formatNumberExact(agg.totalTokens)}
              icon={<Activity className="h-4 w-4" />}
              tone="info"
            />
            <StatCard
              label={t("dashboard.stat.creditsUsed")}
              value={formatCredits(agg.creditsUsed, locale)}
              exact={formatCreditsExact(agg.creditsUsed)}
              icon={<Coins className="h-4 w-4" />}
              tone="orange"
            />
          </div>

          {/* API Keys list */}
          <Card padded={false} className="p-3 sm:p-4">
            <CardHeader title={t("dashboard.apiKeys.title")} />
            {keys.length === 0 && (
              /*
                One line, not a 300px empty card. An account with no keys of
                its own has nothing else to read in this table, but the table
                still renders: the assistant's row is not one of `keys`, and
                its ⋮ is the only place its credential can be created.
              */
              <p className="mb-2 rounded-md border border-dashed border-border px-3 py-2.5 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  {t("dashboard.apiKeys.empty.title")}
                </span>
                {" · "}
                {t("dashboard.apiKeys.empty.hint")}
              </p>
            )}
            <div className="overflow-x-auto -mx-3 sm:mx-0">
              <Table bare>
                <THead>
                  <TR>
                    <TH className="whitespace-nowrap">{t("admin.keys.create.label")}</TH>
                    <TH className="hidden md:table-cell whitespace-nowrap">{t("dashboard.table.modelScope")}</TH>
                    <TH className="hidden lg:table-cell whitespace-nowrap">{t("dashboard.table.lastUsed")}</TH>
                    <TH className="hidden xl:table-cell whitespace-nowrap">{t("admin.keys.create.expiresAt")}</TH>
                    <TH className="whitespace-nowrap">{t("dashboard.table.status")}</TH>
                    <TH className="whitespace-nowrap">{t("common.actions")}</TH>
                  </TR>
                </THead>
                <TBody>
                  {/* The assistant's credential is a real key, charged to the
                      same balance, but `keys` omits it on purpose: it must not
                      count against `maxActiveKeys` and cannot be used as a
                      bearer key. Omitting it from the list as well hid the one
                      credential the assistant spends, so its row is drawn here
                      explicitly — and always, because before it is created
                      this row's ⋮ is the only way to create it.

                      First, not last: it is the account-level credential, the
                      one that outlives every key below it, and it is the row a
                      new account has before it has any key at all. */}
                  <TR key="assistant" id="assistant-key" className="bg-primary/[0.03]">
                    <TD className="font-medium">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {/* A distinct mark: this row is the one credential that
                            turns the assistant on, not just another key. */}
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                          <Sparkles className="h-3 w-3" aria-hidden />
                          {assistantRowLabel}
                        </span>
                      </div>
                      {!assistantCredentialUsable && (
                        <div className="mt-0.5 text-xs font-normal text-amber-700 dark:text-amber-300">
                          {t("dashboard.assistantKey.rowHint")}
                        </div>
                      )}
                    </TD>
                    <TD className="hidden md:table-cell text-muted-foreground">
                      {assistantCredential && assistantCredential.key.allowedModels.length > 0
                        ? assistantCredential.key.allowedModels.join(", ")
                        : t("dashboard.table.inheritsAccount")}
                    </TD>
                    <TD className="hidden lg:table-cell text-muted-foreground">
                      {formatDate(assistantCredential?.key.lastUsedAt, timeZone)}
                    </TD>
                    <TD className="hidden xl:table-cell text-muted-foreground">
                      {formatDate(assistantCredential?.key.expiresAt, timeZone)}
                    </TD>
                    <TD>
                      {assistantCredential ? (
                        <KeyStatusBadge apiKey={assistantCredential.key} />
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {t("assistant.credential.status.none")}
                        </span>
                      )}
                    </TD>
                    <TD>
                      <AssistantKeyActions initialNeeds={!assistantCredentialUsable} />
                    </TD>
                  </TR>

                  {keys.map((k) => (
                    <TR key={k.id}>
                      <TD className="font-medium">{k.label}</TD>
                      <TD className="hidden md:table-cell text-muted-foreground">
                        {k.allowedModels.length > 0
                          ? k.allowedModels.join(", ")
                          : t("dashboard.table.inheritsAccount")}
                      </TD>
                      <TD className="hidden lg:table-cell text-muted-foreground">
                        {formatDate(k.lastUsedAt, timeZone)}
                      </TD>
                      <TD className="hidden xl:table-cell text-muted-foreground">
                        {formatDate(k.expiresAt, timeZone)}
                      </TD>
                      <TD>
                        {/* The status, once. It used to be a bare dot here
                            and a badge in the actions cell — the same fact
                            twice in one row, and the two disagreed about a
                            key that was switched off or forced off. */}
                        <KeyStatusBadge apiKey={k} />
                      </TD>
                      <TD>
                        <UserKeyActions apiKey={k} timeZone={timeZone} />
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          </Card>

          {/* Usage: the trend, where the credits went, and the filters for both. */}
          <section>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              {t("usage.title")}
            </h2>

            <div className="mt-3 space-y-3">
              <Card padded={false} className="space-y-2.5 p-3 sm:p-4">
                {/*
                  Four labelled rows, one decision each — the same shape as the
                  admin usage screen. A label column keeps every strip on the
                  same left edge and on the same 32px baseline, so the controls
                  stop wrapping into ragged bands of different widths. The reset
                  link rides in the top-right corner and drops below the rows
                  when there is no room for it.
                */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-3">
                    <UsageScopePicker
                      basePath={BASE_PATH}
                      params={{ range: range.key, ...rangeParams, metric, group }}
                      scope={scope}
                      keyId={effectiveKeyId}
                      model={effectiveModel}
                      keys={keys.map((key) => ({
                        value: key.id,
                        label: key.label,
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

                {/*
                  The answer sits in the same card as the controls that choose
                  it. Two cards put the filters in one box and the trend in the
                  next, so the reader had to look back up to check which window
                  the bars belonged to — and the range label was printed twice.
                */}
                {hasUsage ? (
                  <div className="border-t border-border pt-2.5">
                    <CardHeader title={t("usage.chart.title")} />
                    {/*
                      The cache hit rate, above the trend it explains.

                      A trend of "input tokens" on its own says nothing about
                      how much of it was free: the same bar is 100% billed or
                      40% billed depending on cache, and the reader has no way
                      to tell which they are looking at.

                      `cacheHitRate` returns null when nothing in the period
                      reported a cache, and null is shown as 「未上报」 rather
                      than as 0%. Those are different facts — "no prompt was
                      ever cached" is a claim about a vendor, and "this vendor
                      does not report a cache" is what an empty column has
                      actually told us.

                      One line, not a 40px tile: the rate is a caption to the
                      bars, and a tile this size beside them was read as one of
                      the page's top-level figures.
                    */}
                    {(() => {
                      const hit = cacheHitRate(report.summary);
                      return (
                        <div className="mb-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                          <span
                            className={cn(
                              "flex h-5 w-5 shrink-0 items-center justify-center rounded",
                              hit !== null && hit.rate > 0
                                ? "bg-success/10 text-success"
                                : "bg-muted text-muted-foreground",
                            )}
                          >
                            <Database className="h-3.5 w-3.5" />
                          </span>
                          <span className="uppercase tracking-wider text-muted-foreground">
                            {t("usage.stat.cacheHit")}
                          </span>
                          <span className="font-semibold tabular-nums text-foreground">
                            {hit === null
                              ? t("usage.stat.cacheUnreported")
                              : `${(hit.rate * 100).toFixed(1)}%`}
                          </span>
                          <span className="text-muted-foreground">
                            {hit === null
                              ? t("usage.stat.cacheUnreportedHint")
                              : t("usage.stat.cacheHitHint", {
                                  cached: formatNumber(hit.cachedTokens, locale),
                                  // The denominator the rate was computed from,
                                  // taken from the same object. Printing the
                                  // whole period's prompt tokens here put two
                                  // different fractions on screen at once.
                                  prompt: formatNumber(hit.reportedPromptTokens, locale),
                                  reported: formatNumber(hit.reportedRequests, locale),
                                })}
                          </span>
                        </div>
                      );
                    })()}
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
                        value: formatUsageMetric(pace.average, metric, locale),
                        peak: formatUsageMetric(pace.peak, metric, locale),
                      })}
                      emptyLabel={t("usage.empty")}
                    />
                  </div>
                ) : (
                  <p className="border-t border-border pt-2.5 text-xs text-muted-foreground">
                    {t("usage.empty")}
                  </p>
                )}
              </Card>

              {/*
                Web search is a side channel: most accounts never call it, and a
                card that reads "0" on every visit still costs a third of the
                fold. It appears once the chosen period actually has a call.
              */}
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

              {/*
                No rows, no card. The table's own empty state was a bordered
                box holding one sentence directly under the chart, which had
                just said the same sentence.
              */}
              {rows.length > 0 && (
                <Card padded={false} className="p-3 sm:p-4">
                  <CardHeader title={t("usage.breakdown.title")} description={rangeLabel} />
                  <UsageBreakdownTable
                    rows={rows}
                    locale={locale}
                    headers={headers}
                    emphasis={metric}
                    shareOf={metric}
                    totalLabel={t("usage.table.total")}
                    emptyLabel={t("usage.empty")}
                  />
                </Card>
              )}
            </div>
          </section>

          <p className="text-center text-xs text-muted-foreground">
            {t("dashboard.help.contactAdmin")}
          </p>
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
