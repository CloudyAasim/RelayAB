import { redirect } from "next/navigation";
import Link from "next/link";
import {
  BarChart3,
  BookOpen,
  Boxes,
  FileText,
  Image as ImageIcon,
  KeyRound,
  Megaphone,
  Package,
  Search,
  Server,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";

import { getCurrentUser } from "@/lib/auth/session";
import { countUsers, listRecentUsers } from "@/lib/db/users";
import { listAllApiKeyIdsForUsage, listAllApiKeys } from "@/lib/db/keys";
import { listPlans } from "@/lib/db/plans";
import { listProviders } from "@/lib/db/providers";
import { listRecentUsage } from "@/lib/db/usage";
import { keyStatus } from "@/lib/keys/status";
import { Badge } from "@/components/ui/Badge";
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
import { sumAllTimeCached } from "@/lib/usage/load";
import type { UsageSummary } from "@/lib/usage/report";
import { PanelNavTile } from "@/components/shared/ServicePanelTiles";

const RECENT_USERS = 3;
const RECENT_REQUESTS = 5;

export const dynamic = "force-dynamic";

/**
 * The admin service panel: a top data strip of genuine totals (each cell a
 * one-step link), a directory of every admin destination grouped by function,
 * and a compact usage preview. Each read is isolated so one failed query
 * cannot turn the other figures into forged zeros.
 */
export default async function AdminOverviewPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const timeZone = timezoneToIana(user.timezone);
  const { t, locale } = await getT();

  const [usersResult, recentUsersResult, keysResult, providersResult, usageIdsResult, plansResult] =
    await Promise.allSettled([
      countUsers(),
      listRecentUsers(RECENT_USERS),
      listAllApiKeys({ excludePlanKeys: true }),
      listProviders(),
      listAllApiKeyIdsForUsage(),
      listPlans(),
    ]);

  const userCount = valueOrNull(usersResult);
  const recentUsers = valueOrNull(recentUsersResult);
  const keys = valueOrNull(keysResult);
  const providers = valueOrNull(providersResult);
  const usageKeyIds = valueOrNull(usageIdsResult);
  const plans = valueOrNull(plansResult);

  const lifetime = usageKeyIds === null ? null : await safeLifetime(usageKeyIds);
  const recentUsage =
    usageKeyIds === null ? null : await safeRecentUsage(usageKeyIds, RECENT_REQUESTS);
  const activeKeys =
    keys === null ? null : keys.filter((k) => keyStatus(k) === "enabled").length;
  const enabledProviders =
    providers === null ? null : providers.filter((p) => p.enabled).length;
  const newestUser = recentUsers?.[0] ?? null;
  const planCount = plans === null ? null : plans.length;

  const accountsHint = newestUser
    ? `${t("admin.overview.recentUsers")}: ${formatUserIdentity(newestUser.username, newestUser.displayName)} · ${formatDate(newestUser.createdAt, timeZone)}`
    : recentUsers === null
      ? t("dashboard.panel.unavailable")
      : t("admin.overview.emptyUsers");

  const providersHint =
    providers === null
      ? undefined
      : providers.length === 0
        ? t("admin.providers.empty.title")
        : undefined;

  const groups: Array<{
    label: string;
    items: Array<{ href: string; icon: LucideIcon; label: string }>;
  }> = [
    {
      label: t("nav.group.accounts"),
      items: [
        { href: "/admin/accounts/users", icon: Users, label: t("admin.accounts.tabs.users") },
        { href: "/admin/accounts/groups", icon: Users, label: t("admin.accounts.tabs.groups") },
        { href: "/admin/accounts/keys", icon: KeyRound, label: t("admin.accounts.tabs.keys") },
      ],
    },
    {
      label: t("nav.group.providers"),
      items: [
        { href: "/admin/providers", icon: Server, label: t("admin.providers.tabs.models") },
        { href: "/admin/providers/media", icon: ImageIcon, label: t("admin.providers.tabs.media") },
        { href: "/admin/providers/search", icon: Search, label: t("admin.providers.tabs.search") },
        { href: "/admin/providers/other", icon: Boxes, label: t("admin.providers.tabs.others") },
        { href: "/admin/providers/plans", icon: Package, label: t("admin.providers.tabs.plans") },
      ],
    },
    {
      label: t("nav.group.system"),
      items: [
        { href: "/admin/model-notes", icon: FileText, label: t("admin.modelNotes.nav") },
        { href: "/admin/announcements", icon: Megaphone, label: t("nav.announcements") },
        { href: "/admin/docs", icon: BookOpen, label: t("admin.docs.title") },
        { href: "/admin/settings", icon: Settings, label: t("admin.settings.title") },
      ],
    },
  ];

  const unavailable = t("dashboard.panel.unavailable");

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-4">
      <h1 className="text-xl font-semibold leading-[1.2] tracking-[-0.01em] text-foreground sm:text-2xl">
        {t("admin.overview.title")}
      </h1>

      {/* Top data strip: genuine totals, each cell a one-step link. A failed
          read draws an em dash titled "unavailable", never a forged zero. */}
      <section
        aria-label={t("admin.overview.title")}
        className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-border bg-card px-4 py-3 sm:grid-cols-3 lg:grid-cols-5"
      >
        <StatCell
          href="/admin/accounts/users"
          icon={Users}
          label={t("admin.stat.users")}
          value={userCount === null ? null : formatNumber(userCount, locale)}
          hint={accountsHint}
          unavailable={unavailable}
        />
        <StatCell
          href="/admin/accounts/keys"
          icon={KeyRound}
          label={t("admin.accounts.tabs.keys")}
          value={keys === null || activeKeys === null ? null : `${activeKeys} / ${keys.length}`}
          hint={t("admin.overview.usageActiveKeys")}
          unavailable={unavailable}
        />
        <StatCell
          href="/admin/providers"
          icon={Server}
          label={t("admin.stat.providers")}
          value={
            providers === null || enabledProviders === null
              ? null
              : `${enabledProviders} / ${providers.length}`
          }
          hint={providersHint}
          unavailable={unavailable}
        />
        <StatCell
          href="/admin/providers/plans"
          icon={Package}
          label={t("admin.providers.tabs.plans")}
          value={planCount === null ? null : formatNumber(planCount, locale)}
          unavailable={unavailable}
        />
        <StatCell
          href="/admin/usage"
          icon={BarChart3}
          label={t("admin.stat.requests")}
          value={lifetime ? formatNumber(lifetime.requests, locale) : null}
          exact={lifetime ? formatNumberExact(lifetime.requests) : undefined}
          unavailable={unavailable}
        />
      </section>

      {/* Grouped directory: every admin destination, by function. */}
      <nav aria-label={t("dashboard.panel.nav")} className="space-y-3">
        {groups.map((group) => (
          <div key={group.label} className="space-y-1.5">
            <h2 className="text-xs font-medium text-muted-foreground">{group.label}</h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {group.items.map((item) => (
                <PanelNavTile key={item.href} {...item} />
              ))}
            </div>
          </div>
        ))}
      </nav>

      <section
        aria-labelledby="admin-panel-usage-heading"
        className="space-y-3 rounded-lg border border-border bg-card px-4 py-3"
      >
        <h2 id="admin-panel-usage-heading" className="text-xs font-medium text-muted-foreground">
          {t("usage.title")}
        </h2>
        <dl className="grid grid-cols-3 gap-x-4 gap-y-2 sm:gap-x-6">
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
          <p className="text-xs text-muted-foreground">{t("admin.overview.totalsUnavailable")}</p>
        )}
        {recentUsage === null ? (
          <p className="text-sm text-muted-foreground">{t("admin.overview.loadFailed")}</p>
        ) : recentUsage.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("admin.overview.emptyUsage")}</p>
        ) : (
          <ul className="space-y-1">
            {recentUsage.map((row) => (
              <li key={row.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="shrink-0 font-mono text-muted-foreground">
                  {formatDate(row.createdAt, timeZone)}
                </span>
                <span className="min-w-0 truncate font-mono text-foreground" title={row.model}>
                  {row.model}
                </span>
                <span className="flex-1" />
                <span className="shrink-0 font-mono tabular-nums text-foreground">
                  {row.status === "success" ? formatCredits(row.creditsUsed, locale) : "—"}
                </span>
                <Badge
                  tone={
                    row.status !== "success"
                      ? "danger"
                      : row.billingMode === "estimated"
                        ? "warning"
                        : "neutral"
                  }
                >
                  {row.status !== "success"
                    ? t("admin.overview.billingFailed")
                    : row.billingMode === "estimated"
                      ? t("admin.overview.billingEstimated")
                      : t("admin.overview.billingMeasured")}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function valueOrNull<T>(result: PromiseSettledResult<T>): T | null {
  return result.status === "fulfilled" ? result.value : null;
}

/** One genuine total in the top strip; the whole cell is a one-step link. */
function StatCell({
  href,
  icon: Icon,
  label,
  value,
  hint,
  exact,
  unavailable,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  value: string | null;
  hint?: string;
  exact?: string;
  unavailable: string;
}) {
  return (
    <Link
      href={href}
      className="group -mx-1 min-w-0 rounded-md px-1 py-0.5 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      title={value === null ? unavailable : exactTitle(value, exact)}
    >
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 truncate">{label}</span>
      </span>
      <span className="mt-0.5 block break-words font-mono text-lg font-semibold tabular-nums tracking-tight text-foreground sm:text-xl">
        {value ?? "—"}
      </span>
      {hint && (
        <span className="block truncate text-xs text-muted-foreground" title={hint}>
          {hint}
        </span>
      )}
    </Link>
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
