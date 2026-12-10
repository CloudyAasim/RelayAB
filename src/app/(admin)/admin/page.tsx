import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listUsers } from "@/lib/db/users";
import { listAllApiKeyIdsForUsage, listAllApiKeys } from "@/lib/db/keys";
import { listProviders } from "@/lib/db/providers";
import { listRecentUsage } from "@/lib/db/usage";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import {
  Table,
  THead,
  TBody,
  TR,
  TH,
  TD,
} from "@/components/ui/Table";
import {
  exactTitle,
  formatCredits,
  formatCreditsExact,
  formatNumber,
  formatNumberExact,
  formatDate,
} from "@/lib/utils";
import { timezoneToIana } from "@/lib/timezone";
import { formatUserIdentity } from "@/lib/user-identity";
import { getT } from "@/lib/i18n/server";
import { SectionPageLayout } from "@/components/layouts";
import { sumAllTimeCached } from "@/lib/usage/load";
import type { UsageSummary } from "@/lib/usage/report";
import { Activity, TrendingUp } from "lucide-react";

/** Rows each pane reserves. Data never changes it — that is what keeps the card's height off the data. */
const RECENT_USERS = 5;
const RECENT_REQUESTS = 5;

/**
 * One body row, at a fixed height.
 *
 * A filled row is a line of `text-sm` (20px) inside the table's cell padding:
 * `py-3.5` on a phone (48px), `py-4` from `sm` up (52px). An empty row holds
 * only `&nbsp;`, and its height must track the filled row at both breakpoints —
 * otherwise the card changes height with whether a request has happened yet.
 */
const ROW = "h-12 sm:h-[52px]";

export default async function AdminOverviewPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const timeZone = timezoneToIana(user.timezone);

  const [{ t, locale }, { users }, keys, providers, usageKeyIds] = await Promise.all([
    getT(),
    listUsers({ limit: 200 }),
    listAllApiKeys({ excludePlanKeys: true }),
    listProviders(),
    // Spending is read over every id the money passed through, deleted keys
    // included; `keys` stays the management list the key counter is drawn from.
    listAllApiKeyIdsForUsage(),
  ]);

  // Lifetime totals come from the same cached aggregate the usage screen
  // renders, so the overview does not re-read every key on each visit. A
  // failure there is reported on the usage screen; it must not take the whole
  // overview down with it, so the figures fall back to zero.
  const lifetime = await safeLifetime(usageKeyIds);

  const activeKeys = keys.filter((k) => k.enabled).length;

  const recentUsers = [...users]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, RECENT_USERS);

  // Recent requests. `billingMode` is carried through so the mode column can
  // tell an estimated row (the stream ended before an upstream usage frame
  // arrived) from a measured one.
  const recentUsage = await listRecentUsage(usageKeyIds, { limit: RECENT_REQUESTS });

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("admin.overview.title")}</SectionPageLayout.Title>
      {/*
        No description under the title. The figures below say what this page is
        — 用户、密钥、用量 — and saying it twice is the kind of sentence a
        reader stops reading.
      */}
      <SectionPageLayout.Content>
        {/*
          One summary surface for the page's own numbers.

          Every figure appears once: the six of them read as one row of totals
          instead of two panels a reader has to reconcile.

          The grid's column count comes from the breakpoint, never from the
          data, so the card keeps one height whether the deployment is a day old
          or a year: two up on a phone, three from `sm`, six across from `lg`.
        */}
        <Card>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
            <Figure label={t("admin.stat.users")} value={formatNumber(users.length, locale)} />
            <Figure
              label={t("admin.overview.usageActiveKeys")}
              value={`${activeKeys} / ${keys.length}`}
            />
            <Figure label={t("admin.stat.providers")} value={formatNumber(providers.length, locale)} />
            <Figure
              label={t("admin.stat.requests")}
              value={formatNumber(lifetime.requests, locale)}
              exact={formatNumberExact(lifetime.requests)}
            />
            <Figure
              label={t("admin.overview.usageTotalTokens")}
              value={formatNumber(lifetime.totalTokens, locale)}
              exact={formatNumberExact(lifetime.totalTokens)}
            />
            <Figure
              label={t("admin.overview.usageTotalCredits")}
              value={formatCredits(lifetime.creditsUsed, locale)}
              exact={formatCreditsExact(lifetime.creditsUsed)}
            />
          </dl>
        </Card>

        {/*
          Two panes, one card.

          Stacked full width, each table was a 1280px card holding three or
          four short columns — a band of empty card on both sides of every row,
          and two card borders for what is one block of recent activity. Side by
          side they share the width, and because both reserve the same five rows
          the panes end together: neither leaves a pane of blank card.

          The pair only pairs from `xl`. At `lg` each pane is about 460px wide,
          which is not enough for a timestamp, a model name, a figure and a
          badge — they would wrap into a header row twice as tall as its
          contents.
        */}
        <Card className="mt-6">
          <div className="grid gap-6 xl:grid-cols-2 xl:gap-0 xl:divide-x xl:divide-border">
            <section className="min-w-0 xl:pr-6">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
                <TrendingUp className="h-4 w-4 text-muted-foreground" />
                {t("admin.overview.recentUsers")}
              </h3>
              <Table bare>
                <THead>
                  <TR>
                    <TH className="whitespace-nowrap">{t("admin.users.create.username")}</TH>
                    <TH className="whitespace-nowrap">{t("admin.users.create.role")}</TH>
                    <TH className="whitespace-nowrap">{t("dashboard.table.time")}</TH>
                  </TR>
                </THead>
                <TBody>
                  {Array.from({ length: RECENT_USERS }, (_, i) => {
                    const u = recentUsers[i];
                    if (!u) {
                      return (
                        <TR
                          key={`empty-${i}`}
                          className={`${ROW} hover:bg-transparent`}
                          aria-hidden
                        >
                          <TD>&nbsp;</TD>
                          <TD>&nbsp;</TD>
                          <TD>&nbsp;</TD>
                        </TR>
                      );
                    }
                    const alias = u.displayName?.trim();
                    const hasAlias = Boolean(alias) && alias !== u.username;
                    return (
                      <TR key={u.id} className={ROW}>
                        {/* An identity, not prose: a long display name must not
                            push the pane wider than its half of the card. */}
                        <TD className="whitespace-nowrap">
                          <span
                            className="block max-w-[14rem] truncate"
                            title={formatUserIdentity(u.username, u.displayName)}
                          >
                            <span className="font-medium">{u.username}</span>
                            {hasAlias && (
                              <span className="text-muted-foreground"> · {alias}</span>
                            )}
                          </span>
                        </TD>
                        <TD className="whitespace-nowrap">
                          <Badge tone={u.role === "admin" ? "primary" : "neutral"}>
                            {u.role === "admin"
                              ? t("admin.users.role.admin")
                              : t("admin.users.role.user")}
                          </Badge>
                        </TD>
                        <TD className="whitespace-nowrap text-muted-foreground">
                          {formatDate(u.createdAt, timeZone)}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </section>

            {/* Recent requests. The billing mode lives here as a column — the
                tooltip that used to explain it is a tooltip on this header. */}
            <section className="min-w-0 xl:pl-6">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
                <Activity className="h-4 w-4 text-muted-foreground" />
                {t("admin.overview.recentUsage")}
              </h3>
              <Table bare>
                <THead>
                  <TR>
                    <TH className="whitespace-nowrap">{t("dashboard.table.time")}</TH>
                    {/* 「模型」, not 「模型名称与映射」. A usage row shows the
                        client-visible model name; the upstream name is what the
                        rate table keys on, and the catalog is where the two
                        belong side by side. */}
                    <TH className="whitespace-nowrap">{t("admin.overview.recentUsageModel")}</TH>
                    <TH className="whitespace-nowrap text-right">
                      {t("admin.overview.recentUsageCredits")}
                    </TH>
                    <TH className="whitespace-nowrap" title={t("admin.overview.recentUsageDesc")}>
                      {t("admin.overview.billingMode")}
                    </TH>
                  </TR>
                </THead>
                <TBody>
                  {Array.from({ length: RECENT_REQUESTS }, (_, i) => {
                    const row = recentUsage[i];
                    if (!row) {
                      return (
                        <TR
                          key={`empty-${i}`}
                          className={`${ROW} hover:bg-transparent`}
                          aria-hidden
                        >
                          <TD className="whitespace-nowrap">&nbsp;</TD>
                          <TD className="whitespace-nowrap">&nbsp;</TD>
                          <TD className="whitespace-nowrap">&nbsp;</TD>
                          <TD className="whitespace-nowrap">&nbsp;</TD>
                        </TR>
                      );
                    }
                    return (
                      <TR key={row.id} className={ROW}>
                        <TD className="whitespace-nowrap text-muted-foreground">
                          {formatDate(row.createdAt, timeZone)}
                        </TD>
                        {/* An identifier, not prose: 「MiniMax-M3.1-Flash」 broken
                            into three fragments is not a model name any more. */}
                        <TD className="whitespace-nowrap">
                          <span
                            className="block max-w-[12rem] truncate font-mono text-xs"
                            title={row.model}
                          >
                            {row.model}
                          </span>
                        </TD>
                        <TD className="whitespace-nowrap text-right">
                          {row.status === "success" ? formatCredits(row.creditsUsed, locale) : "—"}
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
                    );
                  })}
                </TBody>
              </Table>
            </section>
          </div>
        </Card>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}

/**
 * One lifetime total, with the name above it.
 *
 * Labels sit above rather than beside the figure, so six of them fit two to a
 * phone row and stand one beside the other on a desktop.
 */
function Figure({ label, value, exact }: { label: string; value: string; exact?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      {/* `break-words`, not `truncate`: these are lifetime totals, and the one
          thing worse than a wrapped figure is an ellipsis where the number
          should be. */}
      <dd
        className="mt-0.5 break-words text-xl font-semibold tabular-nums tracking-tight text-foreground sm:text-2xl"
        title={exactTitle(value, exact)}
      >
        {value}
      </dd>
    </div>
  );
}

const EMPTY_USAGE: UsageSummary = {
  requests: 0,
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  creditsUsed: 0,
  images: 0,
  cachedPromptTokens: 0,
  cacheReportedPromptTokens: 0,
  cacheReportedRequests: 0,
};

/**
 * The cached lifetime aggregate, or zeroes if it could not be read.
 *
 * The usage screen is where a failing aggregate is reported. Here it only
 * feeds a few numbers, and a throw would turn the whole overview — users,
 * keys, providers — into an error page over a figure that is already 0 on a
 * fresh deployment.
 */
async function safeLifetime(usageKeyIds: readonly string[]): Promise<UsageSummary> {
  try {
    return await sumAllTimeCached(usageKeyIds);
  } catch {
    return EMPTY_USAGE;
  }
}
