import { redirect } from "next/navigation";
import Link from "next/link";
import {
  BarChart3,
  BookOpen,
  FlaskConical,
  KeyRound,
  Megaphone,
  Package,
  Settings,
  Sparkles,
} from "lucide-react";

import { getCurrentUser } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { legacyDashboardDestination } from "@/lib/usage/view-prefs";
import { SectionPageLayout } from "@/components/layouts";
import { cachedGetUserById, cachedListApiKeysByUser } from "@/lib/db/data-cache";
import { listApiKeyIdsForUsage } from "@/lib/db/keys";
import { getAssistantCredential } from "@/lib/db/assistant-keys";
import { listPlans } from "@/lib/db/plans";
import { isLocalPlan } from "@/lib/plans/types";
import { keyStatus } from "@/lib/keys/status";
import { listPublishedAnnouncements, toPublicAnnouncement } from "@/lib/db/announcements";
import { loadUsageReportCached } from "@/lib/usage/load";
import { resolveRange, type UsageSummary } from "@/lib/usage/report";
import { timezoneToIana, timezoneOffsetMinutes } from "@/lib/timezone";
import { formatCredits, formatNumber, formatDate } from "@/lib/utils";
import { Badge } from "@/components/ui/Badge";
import { PanelFeaturedTile, PanelNavTile, formatPanelQuota, panelAssistantState } from "@/components/shared/ServicePanelTiles";
import { CreateKeyButton } from "./CreateKeyButton";

export const dynamic = "force-dynamic";

interface DashboardPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * The personal service panel: two large clickable summaries (keys, usage) with
 * real small figures, a compact secondary navigation, and the latest notice.
 * It is a panel, not a landing essay: no key table and no usage charts live
 * here — those have their own routes. Every figure is genuine; a failing read
 * says unavailable instead of inventing a zero.
 */
export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const sessionUser = await getCurrentUser();
  if (!sessionUser) redirect("/login");

  const sp = await searchParams;
  const destination = legacyDashboardDestination(sp);
  if (destination) redirect(destination);

  const { t, locale } = await getT();
  const timeZone = timezoneToIana(sessionUser.timezone);
  const tzOffsetMinutes = timezoneOffsetMinutes(sessionUser.timezone);

  const [fullUser, keyPage, assistantCredential, plans] = await Promise.all([
    cachedGetUserById(sessionUser.id),
    cachedListApiKeysByUser(sessionUser.id, 200),
    getAssistantCredential(sessionUser.id),
    listPlans({ enabledOnly: true }),
  ]);
  // The assistant credential is not one of the account's own keys.
  const keys = keyPage.keys;
  const keysTruncated = keyPage.nextCursor !== null;
  const keyCount = keysTruncated ? `${keys.length}+` : String(keys.length);
  const enabledKeys = keys.filter((k) => keyStatus(k) === "enabled").length;

  let usageSummary: UsageSummary | null = null;
  let usageUnavailable = false;
  try {
    const ids = await listApiKeyIdsForUsage(sessionUser.id);
    const report = await loadUsageReportCached({
      keyIds: ids,
      tzOffsetMinutes,
      range: resolveRange({ key: "7d", tzOffsetMinutes }),
    });
    usageSummary = report.summary;
  } catch {
    usageUnavailable = true;
  }

  let latest: ReturnType<typeof toPublicAnnouncement> | null = null;
  let announcementsUnavailable = false;
  try {
    const published = await listPublishedAnnouncements();
    latest = published[0] ? toPublicAnnouncement(published[0]) : null;
  } catch {
    announcementsUnavailable = true;
  }

  const quotaLimit = fullUser?.quotaLimit ?? 0;
  const quotaUsed = fullUser?.quotaUsed ?? 0;
  const remaining = Math.max(0, quotaLimit - quotaUsed);
  const neverGranted = quotaLimit === 0;
  const exhausted = quotaLimit > 0 && quotaUsed >= quotaLimit;
  const validPlans = plans.filter(
    (p) => !isLocalPlan(p) && (fullUser?.allowedPlans ?? []).includes(p.id),
  ).length;
  const unitLabel = fullUser ? t("admin.keys.create.quotaType." + fullUser.quotaType) : "";

  const assistantState = panelAssistantState(assistantCredential);

  const allocation = fullUser
    ? {
        maxActiveKeys: fullUser.maxActiveKeys,
        // The create-key quota stays aligned with the backend's stored-switch check.
        activeKeyCount: keys.filter((k) => k.enabled).length,
        allowedModels: fullUser.allowedModels,
      }
    : null;

  return (
    <SectionPageLayout headerInline>
      <SectionPageLayout.Title>{t("dashboard.title")}</SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <CreateKeyButton allocation={allocation} />
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <PanelFeaturedTile
              id="assistant-key"
              href="/dashboard/keys"
              icon={KeyRound}
              title={t("dashboard.apiKeys.title")}
              summary={
                <>
                  <span className="font-mono tabular-nums text-foreground">{keyCount}</span>
                  {" "}{t("dashboard.panel.keysCount")}
                  {!keysTruncated && (
                    <>
                      {" · "}
                      <span className="font-mono tabular-nums text-foreground">{enabledKeys}</span>
                      {" "}{t("dashboard.status.enabled")}
                    </>
                  )}
                </>
              }
              hint={keys.length === 0 ? t("dashboard.apiKeys.empty.title") : undefined}
            />
            <PanelFeaturedTile
              href="/dashboard/usage"
              icon={BarChart3}
              title={t("usage.title")}
              summary={
                usageUnavailable || !usageSummary ? (
                  t("dashboard.panel.unavailable")
                ) : (
                  <>
                    <span className="font-mono tabular-nums text-foreground">
                      {formatCredits(usageSummary.creditsUsed, locale)}
                    </span>
                    {" "}{t("usage.table.credits")}
                    {" · "}
                    <span className="font-mono tabular-nums text-foreground">
                      {formatNumber(usageSummary.requests, locale)}
                    </span>
                    {" "}{t("usage.table.requests")}
                  </>
                )
              }
              hint={usageUnavailable || !usageSummary ? undefined : t("usage.range.7d")}
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            {fullUser ? (
              <>
                <span className="flex items-baseline gap-1.5">
                  <span className="text-xs text-muted-foreground">{t("dashboard.pool.title")}</span>
                  <span className="font-mono tabular-nums text-foreground">
                    {formatPanelQuota(fullUser.quotaType, remaining, locale)}
                  </span>
                  <span className="text-xs text-muted-foreground">{unitLabel}</span>
                </span>
                <span className="flex items-baseline gap-1.5">
                  <span className="text-xs text-muted-foreground">{t("dashboard.panel.used")}</span>
                  <span className="font-mono tabular-nums text-foreground">
                    {formatPanelQuota(fullUser.quotaType, quotaUsed, locale)}
                  </span>
                  <span className="text-xs text-muted-foreground">{unitLabel}</span>
                </span>
                {(neverGranted || exhausted) &&
                  (validPlans > 0 ? (
                    <span className="text-xs text-muted-foreground">
                      {t("dashboard.panel.validPlans", { count: validPlans })}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">{t("dashboard.pool.contactAdmin")}</span>
                  ))}
              </>
            ) : (
              <span className="text-xs text-muted-foreground">{t("dashboard.panel.unavailable")}</span>
            )}
          </div>

          <nav
            aria-label={t("dashboard.panel.nav")}
            className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
          >
            <PanelNavTile
              href="/dashboard/plans"
              icon={Package}
              label={t("nav.plans")}
              badge={
                <Badge tone="neutral" className="shrink-0 font-mono tabular-nums">
                  {validPlans}
                </Badge>
              }
            />
            <PanelNavTile href="/dashboard/models" icon={FlaskConical} label={t("nav.models")} />
            <PanelNavTile
              href="/dashboard/assistant"
              icon={Sparkles}
              label={t("nav.assistant")}
              badge={
                <Badge
                  tone={
                    assistantState === "enabled"
                      ? "success"
                      : assistantState === "disabled"
                        ? "warning"
                        : "neutral"
                  }
                >
                  {assistantState === "enabled"
                    ? t("dashboard.status.enabled")
                    : assistantState === "disabled"
                      ? t("dashboard.status.disabled")
                      : t("assistant.credential.status.none")}
                </Badge>
              }
            />
            <PanelNavTile href="/dashboard/announcements" icon={Megaphone} label={t("announcements.title")} />
            <PanelNavTile href="/dashboard/docs" icon={BookOpen} label={t("nav.docs")} />
            <PanelNavTile href="/dashboard/settings" icon={Settings} label={t("nav.settings")} />
          </nav>

          <section
            aria-labelledby="panel-latest-heading"
            className="space-y-1.5"
          >
            <h2 id="panel-latest-heading" className="text-xs font-medium text-muted-foreground">
              {t("dashboard.panel.latest")}
            </h2>
            {announcementsUnavailable ? (
              <p className="mt-1.5 text-sm text-muted-foreground">{t("dashboard.panel.unavailable")}</p>
            ) : latest ? (
              <Link
                href={`/dashboard/announcements/${latest.id}`}
                className="mt-1.5 flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md text-sm hover:underline"
              >
                <span className="min-w-0 break-words font-medium text-foreground">{latest.title}</span>
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {formatDate(latest.createdAt, timeZone)}
                </span>
              </Link>
            ) : (
              <p className="mt-1.5 text-sm text-muted-foreground">{t("dashboard.panel.noAnnouncements")}</p>
            )}
          </section>
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}