import { redirect } from "next/navigation";
import Link from "next/link";

import { getCurrentUser } from "@/lib/auth/session";
import { KeyStatusBadge } from "@/components/keys/KeyStatusBadge";
import {
  Table,
  THead,
  TBody,
  TR,
  TH,
  TD,
} from "@/components/ui/Table";
import { formatNumber, formatDate, cn } from "@/lib/utils";
import { timezoneToIana, timezoneOffsetMinutes } from "@/lib/timezone";
import { getT } from "@/lib/i18n/server";
import { listProviders } from "@/lib/db/providers";
import { listPlans } from "@/lib/db/plans";
import { isLocalPlan } from "@/lib/plans/types";
import { keyStatus } from "@/lib/keys/status";
import { listMediaProviders } from "@/lib/db/media-providers";
import { groupModelsByKind, type ModelGroup } from "@/lib/admin/model-groups";
import { listApiKeyIdsForUsage } from "@/lib/db/keys";
import { getAssistantCredential, getAssistantPromptPrefs } from "@/lib/db/assistant-keys";
import { ASSISTANT_KEY_LABEL, assistantKeyLabel } from "@/lib/assistant-key-label";
import { SectionPageLayout } from "@/components/layouts";
import { UsageScopePicker } from "@/components/usage/UsageScopePicker";
import { UsageRangePicker } from "@/components/usage/UsageRangePicker";
import { UsageFilterReset } from "@/components/usage/UsageFilterControls";
import { UsageViewTabs } from "@/components/usage/UsageViewTabs";
import { UsageWebSearchCard } from "@/components/usage/UsageWebSearchCard";
import { UsageReportView } from "@/components/usage/UsageReportView";
import { UsageFilterToggle } from "@/components/usage/UsageFilterToggle";
import { UsageCollapsiblePanel } from "@/components/usage/UsageCollapsiblePanel";
import { ExpandableTableRows } from "./ExpandableTableRows";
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
import {
  CreateKeyButton,
  type UserAllocation,
} from "./CreateKeyButton";
import { UserKeyActions } from "./UserKeyActions";
import { AssistantKeyActions } from "./AssistantKeyActions";
import { AssistantCreateEntry } from "./AssistantCreateEntry";
import { AllocationSummary } from "./AllocationSummary";
import { Sparkles } from "lucide-react";
import { cachedGetUserById, cachedListApiKeysByUser } from "@/lib/db/data-cache";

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
  const tab = first(sp.tab) === "usage" ? "usage" : "key";
  const metric = parseUsageMetric(first(sp.metric));
  const group = first(sp.group) === "model" ? "model" : "key";
  const requestedScope = first(sp.scope);
  const scope: Scope =
    requestedScope === "key" || requestedScope === "model" ? requestedScope : "all";

  const [{ t, locale }, fullUser, keyPage, usageKeyIds, assistantCredential, assistantPromptPrefs, grantedPlans] =
    await Promise.all([
      getT(),
      cachedGetUserById(sessionUser.id),
      cachedListApiKeysByUser(sessionUser.id, 200),
      listApiKeyIdsForUsage(sessionUser.id),
      getAssistantCredential(sessionUser.id),
      getAssistantPromptPrefs(sessionUser.id),
      listPlans({ enabledOnly: true }),
    ]);
  // The plans page's own filter: an enabled, non-local plan the account may
  // reach. A grant of only disabled or local services is not a usable plan, so
  // the zero-balance next step must not point at an empty plans page.
  const hasPlans = grantedPlans.some(
    (p) => !isLocalPlan(p) && (fullUser?.allowedPlans ?? []).includes(p.id),
  );
  const keys = keyPage.keys;
  const assistantKeyId = assistantCredential?.apiKeyId;
  const assistantCredentialUsable = Boolean(
    assistantCredential?.enabled && assistantCredential.key.enabled,
  );
  // The top callout and the amber row hint respect both dismissals: "never
  // show again" (account-level) and the close button (until the key is next
  // enabled and disabled again).
  const assistantPromptSuppressed =
    assistantPromptPrefs.muted || assistantPromptPrefs.closed;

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

  // The heatmap always draws a trailing 26-week calendar, independent of the
  // selected range, so a 7-day choice no longer collapses it to one column.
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

  // Carry usage filters only when there is a usage view to carry. A bare
  // `/dashboard` (or `?tab=key`) links to `/dashboard?tab=usage` so middleware
  // can replay the remembered usage view without stamping defaults over it.
  const usageParamsPresent =
    tab === "usage" ||
    ["range", "scope", "keyId", "model", "metric", "group", "from", "to"].some(
      (key) => sp[key] !== undefined,
    );
  const keyTotal = keys.length + (assistantCredential ? 1 : 0);
  const tabHref = (target: "key" | "usage") => {
    const q = new URLSearchParams();
    q.set("tab", target);
    if (usageParamsPresent) {
      const carry: Record<string, string | undefined> = {
        range: range.key,
        metric,
        group,
        scope,
        from: fromParam,
        to: toParam,
        keyId: effectiveKeyId,
        model: effectiveModel,
      };
      for (const [k, v] of Object.entries(carry)) if (v) q.set(k, v);
    }
    return `${BASE_PATH}?${q.toString()}`;
  };
  // Real keys ordered by whether they can serve, then most recently used.
  const sortedKeys = [...keys].sort((a, b) => {
    const live = (k: typeof a) => (keyStatus(k) === "enabled" ? 0 : 1);
    return live(a) - live(b) || (Date.parse(b.lastUsedAt ?? "") || 0) - (Date.parse(a.lastUsedAt ?? "") || 0);
  });

  const scopeText = (models: string[]) =>
    models.length > 0 ? models.join(", ") : t("dashboard.table.inheritsAccount");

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
    <SectionPageLayout headerInline>
      <SectionPageLayout.Title>
        {t("dashboard.title")}
      </SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <CreateKeyButton allocation={allocation} />
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div className="space-y-8">
          {fullUser && (
            <AllocationSummary
              quotaType={fullUser.quotaType}
              quotaLimit={fullUser.quotaLimit}
              quotaUsed={fullUser.quotaUsed}
              allowedModels={fullUser.allowedModels}
              modelGroups={modelGroups}
              hasPlans={hasPlans}
            />
          )}

          <nav aria-label={t("dashboard.tabs.label")} className="flex items-center gap-1 rounded-md bg-muted p-1">
            {(
              [
                { id: "key", label: t("dashboard.tab.keys") },
                { id: "usage", label: t("dashboard.tab.usage") },
              ] as const
            ).map((option) => (
              <Link
                key={option.id}
                href={tabHref(option.id)}
                prefetch={false}
                aria-current={tab === option.id ? "page" : undefined}
                className={cn(
                  "inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:h-9 sm:flex-none",
                  tab === option.id
                    ? "bg-card font-medium text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
                {option.id === "key" && (
                  <span className="font-mono text-xs tabular-nums opacity-70" aria-hidden="true">
                    {keyTotal}
                  </span>
                )}
              </Link>
            ))}
          </nav>

          {tab === "key" && (
          <section aria-labelledby="dashboard-keys-heading">
            <h3 id="dashboard-keys-heading" className="sr-only">
              {t("dashboard.apiKeys.title")}
            </h3>

            {/* An uncreated credential is not a key: one quiet independent entry,
                not a blank row in the list, and not counted above. */}
            {!assistantCredential && <AssistantCreateEntry />}

            {keys.length === 0 && (
              <p className="mb-3 rounded border border-dashed border-border px-3 py-2.5 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{t("dashboard.apiKeys.empty.title")}</span>
                {" · "}
                {t("dashboard.apiKeys.empty.hint")}
              </p>
            )}

            {/* Phone: a vertical list. Status sits inline beside the name and the
                action is at the row's edge — nothing scrolls sideways and no
                sticky column covers the status. */}
            <ul className="divide-y divide-border rounded-lg border border-border bg-card md:hidden">
              {assistantCredential && (
                <li className="flex items-start justify-between gap-3 px-3 py-3">
                  <div className="min-w-0 flex-1">
                    <span className="inline-flex items-center gap-1 rounded-sm bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
                      <Sparkles className="h-3 w-3" aria-hidden />
                      {assistantRowLabel}
                    </span>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <KeyStatusBadge apiKey={assistantCredential.key} />
                      <span className="break-words text-xs text-muted-foreground">
                        {scopeText(assistantCredential.key.allowedModels)}
                      </span>
                    </div>
                    {!assistantCredentialUsable && !assistantPromptSuppressed && (
                      <p className="mt-1 break-words text-xs text-muted-foreground">
                        {t("dashboard.assistantKey.rowHint")}
                      </p>
                    )}
                  </div>
                  <AssistantKeyActions initialNeeds={!assistantCredentialUsable} />
                </li>
              )}
              {sortedKeys.map((k) => (
                <li key={k.id} className="flex items-start justify-between gap-3 px-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="break-words font-medium text-foreground">{k.label}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <KeyStatusBadge apiKey={k} />
                      <span className="break-words text-xs text-muted-foreground">
                        {scopeText(k.allowedModels)}
                      </span>
                    </div>
                  </div>
                  <UserKeyActions apiKey={k} timeZone={timeZone} />
                </li>
              ))}
            </ul>

            {/* Desktop: the ledger table. */}
            <div className="hidden overflow-x-auto border-y border-border md:block">
              <Table bare className="[&_td]:py-2.5 [&_th]:py-2.5">
                <THead>
                  <TR>
                    <TH className="whitespace-nowrap">{t("admin.keys.create.label")}</TH>
                    <TH className="hidden whitespace-nowrap md:table-cell">{t("dashboard.table.modelScope")}</TH>
                    <TH className="hidden whitespace-nowrap lg:table-cell">{t("dashboard.table.lastUsed")}</TH>
                    <TH className="hidden whitespace-nowrap xl:table-cell">{t("admin.keys.create.expiresAt")}</TH>
                    <TH className="whitespace-nowrap">{t("dashboard.table.status")}</TH>
                    <TH className="whitespace-nowrap">{t("common.actions")}</TH>
                  </TR>
                </THead>
                <TBody>
                  {assistantCredential && (
                    <TR key="assistant" id="assistant-key">
                      <TD className="font-medium">
                        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-sm bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
                          <Sparkles className="h-3 w-3" aria-hidden />
                          {assistantRowLabel}
                        </span>
                        {!assistantCredentialUsable && !assistantPromptSuppressed && (
                          <div className="mt-0.5 text-xs font-normal text-muted-foreground">
                            {t("dashboard.assistantKey.rowHint")}
                          </div>
                        )}
                      </TD>
                      <TD className="hidden text-muted-foreground md:table-cell">
                        {scopeText(assistantCredential.key.allowedModels)}
                      </TD>
                      <TD className="hidden text-muted-foreground lg:table-cell">
                        {formatDate(assistantCredential.key.lastUsedAt, timeZone)}
                      </TD>
                      <TD className="hidden text-muted-foreground xl:table-cell">
                        {formatDate(assistantCredential.key.expiresAt, timeZone)}
                      </TD>
                      <TD>
                        <KeyStatusBadge apiKey={assistantCredential.key} />
                      </TD>
                      <TD>
                        <AssistantKeyActions initialNeeds={!assistantCredentialUsable} />
                      </TD>
                    </TR>
                  )}

                  <ExpandableTableRows
                    rows={sortedKeys.map((k) => (
                      <TR key={k.id}>
                        <TD className="font-medium">{k.label}</TD>
                        <TD className="hidden text-muted-foreground md:table-cell">
                          {scopeText(k.allowedModels)}
                        </TD>
                        <TD className="hidden text-muted-foreground lg:table-cell">
                          {formatDate(k.lastUsedAt, timeZone)}
                        </TD>
                        <TD className="hidden text-muted-foreground xl:table-cell">
                          {formatDate(k.expiresAt, timeZone)}
                        </TD>
                        <TD>
                          <KeyStatusBadge apiKey={k} />
                        </TD>
                        <TD>
                          <UserKeyActions apiKey={k} timeZone={timeZone} />
                        </TD>
                      </TR>
                    ))}
                    initial={2}
                    colSpan={6}
                    moreLabel={t("dashboard.apiKeys.showMore", {
                      count: Math.max(0, keys.length - 2),
                    })}
                    lessLabel={t("dashboard.apiKeys.showLess")}
                  />
                </TBody>
              </Table>
            </div>
          </section>

          )}

          {tab === "usage" && (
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
                        params={{ tab: "usage", range: range.key, ...rangeParams, metric, group }}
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
                        params={{ tab: "usage", ...scopeParams, metric, group }}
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
                        params={{ tab: "usage", ...scopeParams, range: range.key, ...rangeParams, group }}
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
                        params={{ tab: "usage", ...scopeParams, range: range.key, ...rangeParams, metric }}
                        param="group"
                        active={group}
                        label={t("usage.group.label")}
                        options={[
                          { value: "key", label: t("usage.breakdown.byKey") },
                          { value: "model", label: t("usage.breakdown.byModel") },
                        ]}
                      />
                    </div>
                    <UsageFilterReset href={`${BASE_PATH}?tab=usage&reset=1`} label={t("usage.viewReset")} />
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
          )}
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
