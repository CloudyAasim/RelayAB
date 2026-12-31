import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { countUsers, listRecentUsers } from "@/lib/db/users";
import { listAllApiKeyIdsForUsage, listAllApiKeys } from "@/lib/db/keys";
import { listProviders } from "@/lib/db/providers";
import { listRecentUsage } from "@/lib/db/usage";
import { keyStatus } from "@/lib/keys/status";
import { Card } from "@/components/ui/Card";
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
import Link from "next/link";
import { sumAllTimeCached } from "@/lib/usage/load";
import type { UsageSummary } from "@/lib/usage/report";
import { Activity, TrendingUp } from "lucide-react";

/** How many rows each recent pane reads. */
const RECENT_USERS = 5;
const RECENT_REQUESTS = 5;

export default async function AdminOverviewPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const timeZone = timezoneToIana(user.timezone);

  const [{ t, locale }, userCount, recentUsers, keys, providers, usageKeyIds] = await Promise.all([
    getT(),
    // The true total, not the size of a username-ordered page.
    countUsers(),
    // The newest accounts by creation time, read directly.
    listRecentUsers(RECENT_USERS),
    listAllApiKeys({ excludePlanKeys: true }),
    listProviders(),
    listAllApiKeyIdsForUsage(),
  ]);

  // A failed aggregate is reported as unavailable, never as zero: zero is a
  // real answer ("nothing spent yet") and must not be forged by a read error.
  const lifetime = await safeLifetime(usageKeyIds);
  const recentUsage = await safeRecentUsage(usageKeyIds, RECENT_REQUESTS);

  // "Active" is the gateway's answer (force-disabled and expired are not
  // active), not the stored `enabled` switch.
  const activeKeys = keys.filter((k) => keyStatus(k) === "enabled").length;

  return (
    <div className="switchboard">
      <div className="sb-title">
        <h1 className="text-xl font-semibold tracking-[-0.01em] text-foreground sm:text-2xl">
          {t("admin.overview.title")}
        </h1>
      </div>

      {/* Inventory as a quiet scope line, not a row of metric cards. */}
      <dl className="sb-scope text-sm">
        <div className="flex items-baseline gap-1.5">
          <dt className="text-muted-foreground">{t("admin.stat.users")}</dt>
          <dd className="font-semibold tabular-nums text-foreground">{formatNumber(userCount, locale)}</dd>
        </div>
        <div className="flex items-baseline gap-1.5">
          <dt className="text-muted-foreground">{t("admin.overview.usageActiveKeys")}</dt>
          <dd className="font-semibold tabular-nums text-foreground">{activeKeys} / {keys.length}</dd>
        </div>
        <div className="flex items-baseline gap-1.5">
          <dt className="text-muted-foreground">{t("admin.stat.providers")}</dt>
          <dd className="font-semibold tabular-nums text-foreground">{formatNumber(providers.length, locale)}</dd>
        </div>
      </dl>

      <div className="sb-tools">
        <Link href="/admin/usage" className="text-sm font-medium text-primary underline-offset-2 hover:underline">
          {t("nav.usage")}
        </Link>
      </div>

      <div className="sb-work">
        <Card>
          <dl className="grid grid-cols-3 gap-x-4 gap-y-2 border-b border-border pb-4 sm:gap-x-6">
            <Figure
              label={t("admin.stat.requests")}
              value={lifetime ? formatNumber(lifetime.requests, locale) : null}
              exact={lifetime ? formatNumberExact(lifetime.requests) : undefined}
            />
            <Figure
              label={t("admin.overview.usageTotalTokens")}
              value={lifetime ? formatNumber(lifetime.totalTokens, locale) : null}
              exact={lifetime ? formatNumberExact(lifetime.totalTokens) : undefined}
            />
            <Figure
              label={t("admin.overview.usageTotalCredits")}
              value={lifetime ? formatCredits(lifetime.creditsUsed, locale) : null}
              exact={lifetime ? formatCreditsExact(lifetime.creditsUsed) : undefined}
            />
          </dl>
          {!lifetime && (
            <p className="mt-2 text-xs text-muted-foreground">{t("admin.overview.totalsUnavailable")}</p>
          )}

          <div className="grid gap-6 pt-4 xl:grid-cols-2 xl:gap-0 xl:divide-x xl:divide-border">
            <section className="min-w-0 xl:pr-6">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
                <TrendingUp className="h-4 w-4 text-muted-foreground" />
                {t("admin.overview.recentUsers")}
              </h3>
              {recentUsers.length === 0 ? (
                <EmptyState title={t("admin.overview.emptyUsers")} />
              ) : (
                <Table bare>
                  <THead>
                    <TR>
                      <TH className="whitespace-nowrap">{t("admin.users.create.username")}</TH>
                      <TH className="whitespace-nowrap">{t("admin.users.create.role")}</TH>
                      <TH className="hidden whitespace-nowrap sm:table-cell">{t("dashboard.table.time")}</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {recentUsers.map((u) => {
                      const alias = u.displayName?.trim();
                      const hasAlias = Boolean(alias) && alias !== u.username;
                      return (
                        <TR key={u.id}>
                          <TD className="whitespace-nowrap">
                            <span
                              className="block max-w-[14rem] truncate"
                              title={formatUserIdentity(u.username, u.displayName)}
                            >
                              <span className="font-medium">{u.username}</span>
                              {hasAlias && <span className="text-muted-foreground"> · {alias}</span>}
                            </span>
                          </TD>
                          <TD className="whitespace-nowrap">
                            <Badge tone={u.role === "admin" ? "primary" : "neutral"}>
                              {u.role === "admin" ? t("admin.users.role.admin") : t("admin.users.role.user")}
                            </Badge>
                          </TD>
                          <TD className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
                            {formatDate(u.createdAt, timeZone)}
                          </TD>
                        </TR>
                      );
                    })}
                  </TBody>
                </Table>
              )}
            </section>

            <section className="min-w-0 xl:pl-6">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
                <Activity className="h-4 w-4 text-muted-foreground" />
                {t("admin.overview.recentUsage")}
              </h3>
              {recentUsage === null ? (
                <p className="py-6 text-sm text-muted-foreground">{t("admin.overview.loadFailed")}</p>
              ) : recentUsage.length === 0 ? (
                <EmptyState title={t("admin.overview.emptyUsage")} />
              ) : (
                <Table bare>
                  <THead>
                    <TR>
                      <TH className="hidden whitespace-nowrap sm:table-cell">{t("dashboard.table.time")}</TH>
                      <TH className="whitespace-nowrap">{t("admin.overview.recentUsageModel")}</TH>
                      <TH className="whitespace-nowrap text-right">{t("admin.overview.recentUsageCredits")}</TH>
                      <TH className="whitespace-nowrap" title={t("admin.overview.recentUsageDesc")}>
                        {t("admin.overview.billingMode")}
                      </TH>
                    </TR>
                  </THead>
                  <TBody>
                    {recentUsage.map((row) => (
                      <TR key={row.id}>
                        <TD className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
                          {formatDate(row.createdAt, timeZone)}
                        </TD>
                        <TD className="whitespace-nowrap">
                          <span className="block max-w-[12rem] truncate font-mono text-xs" title={row.model}>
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
                    ))}
                  </TBody>
                </Table>
              )}
            </section>
          </div>
        </Card>
      </div>
    </div>
  );
}

/** One lifetime total; `null` (a failed read) draws an em dash, never a forged 0. */
function Figure({ label, value, exact }: { label: string; value: string | null; exact?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className="mt-0.5 break-words text-xl font-semibold tabular-nums tracking-tight text-foreground sm:text-2xl"
        title={value === null ? undefined : exactTitle(value, exact)}
      >
        {value ?? "—"}
      </dd>
    </div>
  );
}

/** The cached lifetime aggregate, or `null` if it could not be read. */
async function safeLifetime(usageKeyIds: readonly string[]): Promise<UsageSummary | null> {
  try {
    return await sumAllTimeCached(usageKeyIds);
  } catch {
    return null;
  }
}

/** The newest requests, or `null` if they could not be read. */
async function safeRecentUsage(usageKeyIds: readonly string[], limit: number) {
  try {
    return await listRecentUsage(usageKeyIds, { limit });
  } catch {
    return null;
  }
}