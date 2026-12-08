import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listUsers } from "@/lib/db/users";
import { listAllApiKeyIdsForUsage, listAllApiKeys } from "@/lib/db/keys";
import { listProviders } from "@/lib/db/providers";
import { listRecentUsage } from "@/lib/db/usage";
import { Card, CardHeader, StatCard } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import {
  Table,
  THead,
  TBody,
  TR,
  TH,
  TD,
  EmptyState,
} from "@/components/ui/Table";
import { formatCredits, formatNumber, formatDate } from "@/lib/utils";
import { timezoneToIana, timezoneOffsetMinutes } from "@/lib/timezone";
import { formatUserIdentity } from "@/lib/user-identity";
import { getT } from "@/lib/i18n/server";
import { SectionPageLayout } from "@/components/layouts";
import { UsageBarChart } from "@/components/usage/UsageBarChart";
import { cacheHitRate, resolveRange, sortByMetric, usagePace } from "@/lib/usage/report";
import type { UsageGroupRow } from "@/lib/usage/report";
import { loadUsageReportCached, sumAllTimeCached } from "@/lib/usage/load";
import {
  Users,
  KeyRound,
  Server,
  Activity,
  Coins,
  TrendingUp,
  Zap,
  FileText,
  Cpu,
} from "lucide-react";

export default async function AdminOverviewPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const timeZone = timezoneToIana(user.timezone);
  const tzOffsetMinutes = timezoneOffsetMinutes(user.timezone);

  const [{ t }, { users }, keys, providers, usageKeyIds] = await Promise.all([
    getT(),
    listUsers({ limit: 200 }),
    listAllApiKeys({ excludePlanKeys: true }),
    listProviders(),
    // Spending is read over every id the money passed through, deleted keys
    // included; `keys` stays the management list the key counter is drawn from.
    listAllApiKeyIdsForUsage(),
  ]);

  // Lifetime totals and the last seven days are already cached per key set on
  // the usage screen; reusing them here keeps the overview off the hot path
  // instead of re-reading every key's counters on each visit.
  const weekRange = resolveRange({ key: "7d", from: null, to: null, tzOffsetMinutes });
  const [lifetime, week] = await Promise.all([
    sumAllTimeCached(usageKeyIds),
    loadUsageReportCached({
      keyIds: usageKeyIds,
      tzOffsetMinutes,
      range: weekRange,
    }),
  ]);
  const weekCacheHit = cacheHitRate(week.summary);
  const weekPace = usagePace(week.series, "credits");

  // Provider ids are what the usage rows carry; the cards need names.
  const providerNameById = new Map(providers.map((p) => [p.id, p.name]));

  const recentUsers = [...users]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);

  // Recent requests, with the billing mode surfaced. `estimated` means the
  // stream ended before an upstream usage frame arrived, so the tokens were
  // derived from text length rather than measured.
  const recentUsage = await listRecentUsage(usageKeyIds, { limit: 8 });
  // Recent-usage rows reference an account by id. Show the unique username
  // first (with the display name as a secondary hint) so an operator can tell
  // two accounts apart even when they share a display name.
  const userLabelById = new Map(
    users.map((u) => [u.id, formatUserIdentity(u.username, u.displayName)]),
  );

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("admin.overview.title")}</SectionPageLayout.Title>
      {/*
        No description under the title. The four tiles below say what this
        page is — 用量、用户、密钥 — and saying it twice is the kind of
        sentence a reader stops reading.
      */}
      <SectionPageLayout.Content>
        {/* Stat row */}
        {/*
          Two up from the first pixel, not one.

          They were one column below `sm`, so on a phone four tiles stood in a
          stack — 84 pixels each, 384 of them, and the page's real content
          started below the fold. Two up is 160 pixels of the same four
          numbers, and a tile is still wide enough for the largest figure on
          the page.
        */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard
            label={t("admin.stat.users")}
            value={formatNumber(users.length)}
            icon={<Users className="h-4 w-4" />}
            tone="primary"
          />
          <StatCard
            label={t("admin.stat.apiKeys")}
            value={formatNumber(keys.length)}
            icon={<KeyRound className="h-4 w-4" />}
            tone="info"
          />
          <StatCard
            label={t("admin.stat.providers")}
            value={formatNumber(providers.length)}
            icon={<Server className="h-4 w-4" />}
            tone="success"
          />
          <StatCard
            label={t("admin.stat.credits")}
            value={formatCredits(lifetime.creditsUsed)}
            icon={<Coins className="h-4 w-4" />}
            tone="warning"
          />
        </div>

        {/* Seven-day trend — the one figure that changes daily, so it sits
            directly under the counters instead of behind a link. */}
        <Card className="mt-6">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-muted-foreground" />
                {t("admin.overview.trend")}
              </span>
            }
            action={
              <Link
                href="/admin/usage"
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                {t("admin.overview.trendLink")}
              </Link>
            }
          />
          <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Metric
              label={t("admin.overview.trendCredits")}
              value={formatCredits(week.summary.creditsUsed)}
            />
            <Metric
              label={t("admin.overview.trendTokens")}
              value={formatNumber(week.summary.totalTokens)}
            />
            <Metric
              label={t("admin.overview.trendRequests")}
              value={formatNumber(week.summary.requests)}
            />
            <Metric
              label={t("usage.stat.cacheHit")}
              value={weekCacheHit ? `${Math.round(weekCacheHit.rate * 100)}%` : t("usage.stat.cacheUnreported")}
            />
          </div>
          {/* No `summary` prop: the four figures above already say the same
              totals, and saying them twice in one card is noise. */}
          <UsageBarChart
            points={week.series}
            grain={week.range.grain}
            metric="credits"
            metricLabel={t("usage.table.credits")}
            labels={{
              credits: t("usage.table.credits"),
              tokens: t("usage.table.tokens"),
              requests: t("usage.table.requests"),
              images: t("usage.table.images"),
            }}
            paceLabel={t("usage.chart.average", {
              unit: t(week.range.grain === "hour" ? "usage.chart.grainHour" : "usage.chart.grainDay"),
              value: formatCredits(weekPace.average),
              peak: formatCredits(weekPace.peak),
            })}
            emptyLabel={t("usage.empty")}
          />
        </Card>

        {/* Where the spend goes, next to what happened this minute. */}
        <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-muted-foreground" />
                  {t("admin.overview.topModels")}
                </span>
              }
              action={
                <span className="text-xs text-muted-foreground">{t("admin.overview.trend")}</span>
              }
            />
            <ShareList
              rows={week.byModel}
              labelOf={(row) => row.id}
              emptyLabel={t("usage.empty")}
              creditsLabel={t("usage.table.credits")}
              shareLabel={t("usage.table.share")}
            />
          </Card>

          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-muted-foreground" />
                  {t("admin.overview.topProviders")}
                </span>
              }
              action={
                <span className="text-xs text-muted-foreground">{t("admin.overview.trend")}</span>
              }
            />
            <ShareList
              rows={week.byProvider}
              labelOf={(row) => providerNameById.get(row.id) ?? t("admin.overview.removedProvider")}
              emptyLabel={t("usage.empty")}
              creditsLabel={t("usage.table.credits")}
              shareLabel={t("usage.table.share")}
            />
          </Card>
        </div>

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-muted-foreground" />
                  {t("admin.overview.usage")}
                </span>
              }
            />
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Metric
                label={t("admin.overview.usageTotalTokens")}
                value={formatNumber(lifetime.totalTokens)}
              />
              <Metric
                label={t("admin.overview.usageTotalCredits")}
                value={formatCredits(lifetime.creditsUsed)}
              />
              <Metric
                label={t("admin.stat.requests")}
                value={formatNumber(lifetime.requests)}
              />
              <Metric
                label={t("admin.overview.usageActiveKeys")}
                value={`${keys.filter((k) => k.enabled).length} / ${keys.length}`}
              />
            </div>
          </Card>

          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-muted-foreground" />
                  {t("admin.overview.recentUsers")}
                </span>
              }
            />
            {recentUsers.length === 0 ? (
              <EmptyState
                title={t("admin.users.empty.title")}
                description={t("admin.overview.recentUsersEmptyDescription")}
              />
            ) : (
              <Table bare>
                <THead>
                  <TR>
                    <TH>{t("admin.users.create.username")}</TH>
                    <TH>{t("admin.users.create.role")}</TH>
                    <TH>{t("dashboard.table.time")}</TH>
                  </TR>
                </THead>
                <TBody>
                  {recentUsers.map((u) => (
                    <TR key={u.id}>
                      <TD>
                        <div className="font-medium">{u.username}</div>
                        <div className="text-xs text-muted-foreground">{u.displayName}</div>
                      </TD>
                      <TD>
                        <Badge tone={u.role === "admin" ? "primary" : "neutral"}>
                          {u.role === "admin"
                            ? t("admin.users.role.admin")
                            : t("admin.users.role.user")}
                        </Badge>
                      </TD>
                      <TD className="text-muted-foreground">{formatDate(u.createdAt, timeZone)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
        </div>

        {/* Recent requests — the only place the billing mode is visible, so an
            operator can tell an estimated row (stream ended without an
            upstream usage frame) from a measured one. */}
        <Card className="mt-6">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-muted-foreground" />
                {t("admin.overview.recentUsage")}
              </span>
            }
            action={
              <Link
                href="/admin/usage"
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                {t("admin.overview.trendLink")}
              </Link>
            }
          />
          {recentUsage.length === 0 ? (
            <EmptyState
              title={t("admin.overview.recentUsageEmpty")}
            />
          ) : (
            <Table bare>
              <THead>
                <TR>
                  <TH className="whitespace-nowrap">{t("dashboard.table.time")}</TH>
                  {/* The two quietest columns go first on a narrow screen, the
                      same way the account's own key table does it: seven
                      columns on a phone is a row of crumbs and a sideways
                      scroll, and neither of these is what the operator came
                      to read. */}
                  <TH className="hidden sm:table-cell whitespace-nowrap">{t("admin.keys.create.user")}</TH>
                  {/* 「模型」, not 「模型名称与映射」. The header had borrowed the
                      docs page's section title, and the docs page really does
                      show a mapping — the catalog is where a name and the
                      upstream name it is sent as belong side by side. This table
                      shows neither: a usage row shows the client-visible model
                      name (`model` is documented as exactly that), and the
                      upstream name is what the rate table keys on. So the
                      header was promising a second thing the column never
                      said — and being four characters wider than the data it
                      sat over, it was also the widest thing in the column on a
                      narrow screen. */}
                  <TH className="whitespace-nowrap">{t("admin.overview.recentUsageModel")}</TH>
                  {/* 「词元」 and 「积分」, not 「总词元用量」 and 「总积分用量」.
                      The tiles above keep the 「总」, because across a whole
                      deployment the total is the point. Here a row is one
                      request, so its tokens are already that request's total —
                      「总…用量」 said it twice, and at four characters wider
                      than the number underneath it was what made the header
                      break into 「总词元用」/「量」 on a narrow window. */}
                  <TH className="whitespace-nowrap text-right">{t("admin.overview.recentUsageTokens")}</TH>
                  <TH className="whitespace-nowrap text-right">{t("admin.overview.recentUsageCredits")}</TH>
                  <TH className="hidden xl:table-cell whitespace-nowrap text-right">{t("admin.overview.usageCache")}</TH>
                  <TH className="whitespace-nowrap" title={t("admin.overview.recentUsageDesc")}>
                    {t("admin.overview.billingMode")}
                  </TH>
                </TR>
              </THead>
              <TBody>
                {recentUsage.map((row) => (
                  <TR key={row.id}>
                    <TD className="whitespace-nowrap text-muted-foreground">
                      {formatDate(row.createdAt, timeZone)}
                    </TD>
                    {/* An identity, not prose: 「admin（管理员）」 broken into
                        「admin（管理」/「员）」 is one account's name cut in two. */}
                    <TD className="hidden sm:table-cell font-mono text-xs whitespace-nowrap">
                      {userLabelById.get(row.userId) ?? row.userId}
                    </TD>
                    {/* An identifier, not prose: 「MiniMax-M3.1-Flash」 broken
                        into 「MiniMax-」/「M3.1-」/「Flash」 is not a model
                        name any more, it is three fragments of one. */}
                    <TD className="font-mono text-xs whitespace-nowrap">{row.model}</TD>
                    <TD className="whitespace-nowrap text-right">
                      {row.status === "success" ? formatNumber(row.totalTokens) : "—"}
                    </TD>
                    <TD className="whitespace-nowrap text-right">
                      {row.status === "success" ? formatCredits(row.creditsUsed) : "—"}
                    </TD>
                    <TD className="hidden xl:table-cell text-right text-xs whitespace-nowrap">
                      {row.cachedPromptTokens || row.cacheWriteTokens ? (
                        <span title={t("admin.overview.usageCacheHint")}>
                          {row.cacheWriteTokens
                            ? `+${formatNumber(row.cacheWriteTokens)} 写 / `
                            : ""}
                          {formatNumber(row.cachedPromptTokens ?? 0)} 读
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TD>
                    <TD className="whitespace-nowrap">
                      {row.status !== "success" ? (
                        <Badge tone="danger">{t("admin.overview.billingFailed")}</Badge>
                      ) : row.billingMode === "estimated" ? (
                        <Badge tone="warning">{t("admin.overview.billingEstimated")}</Badge>
                      ) : (
                        <Badge tone="neutral">{t("admin.overview.billingMeasured")}</Badge>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}

/**
 * One figure, with its name above it.
 *
 * These were three bordered boxes in a row. A border inside the card's own
 * border is a box in a box, and each box held a single line of text in 42
 * pixels — with the name pinned to the far left of the card and the figure to
 * the far right, so on a full-width card the two were most of a screen apart
 * and the space between them was nothing.
 *
 * The name now sits on top of the figure, in the width the figure needs, and
 * nothing is boxed.
 */
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 font-mono text-lg font-medium text-foreground">{value}</div>
    </div>
  );
}

/**
 * Top spenders by credits, as a ranked bar list.
 *
 * A table of model names was one column of text beside a column of numbers;
 * the bar carries the same comparison by length, so the ranking reads without
 * subtracting figures. Zero-credit rows are dropped — seven days of a key that
 * only ever failed requests still qualifies for the list, and 0 next to 0 says
 * nothing.
 *
 * A share under half a percent still gets a sliver: the bar is a proportion,
 * and rounding a real number to an invisible one reads as "no spend at all".
 */
function ShareList({
  rows,
  labelOf,
  emptyLabel,
  creditsLabel,
  shareLabel,
}: {
  rows: UsageGroupRow[];
  labelOf: (row: UsageGroupRow) => string;
  emptyLabel: string;
  creditsLabel: string;
  shareLabel: string;
}) {
  const top = sortByMetric(rows.filter((row) => row.creditsUsed > 0), "credits").slice(0, 5);
  if (top.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{emptyLabel}</p>;
  }
  const total = top.reduce((sum, row) => sum + row.creditsUsed, 0);
  return (
    <div className="space-y-3">
      {top.map((row) => {
        const share = row.creditsUsed / total;
        return (
          <div key={row.id}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate font-mono text-xs" title={labelOf(row)}>
                {labelOf(row)}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                <span className="font-mono text-foreground">{formatCredits(row.creditsUsed)}</span>
                {" · "}
                {Math.round(share * 100)}% {shareLabel}
              </span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-muted" aria-hidden>
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${Math.max(share * 100, 1)}%` }}
              />
            </div>
            <span className="sr-only">
              {labelOf(row)}: {formatCredits(row.creditsUsed)} {creditsLabel}
            </span>
          </div>
        );
      })}
    </div>
  );
}
