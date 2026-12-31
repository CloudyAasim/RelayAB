import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { announcementState, listAnnouncements } from "@/lib/db/announcements";
import { timezoneToIana } from "@/lib/timezone";
import { formatDate } from "@/lib/utils";
import { SectionPageLayout } from "@/components/layouts";
import { Card } from "@/components/ui/Card";
import { Badge, type Tone } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/Table";
import { getT } from "@/lib/i18n/server";
import { CalendarClock, Megaphone } from "lucide-react";
import { CreateAnnouncementButton } from "./CreateAnnouncementButton";
import { AnnouncementActions } from "./AnnouncementActions";
import { LevelBadge } from "@/components/announcements/LevelBadge";
import type { AnnouncementState } from "@/lib/announcements/types";

export const dynamic = "force-dynamic";

const STATE_TONE: Record<AnnouncementState, Tone> = {
  live: "success",
  scheduled: "info",
  expired: "neutral",
  off: "neutral",
};

export default async function AnnouncementsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const { t } = await getT();
  const timeZone = timezoneToIana(user.timezone);
  const now = new Date();
  const announcements = await listAnnouncements();

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("admin.announcements.title")}</SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <CreateAnnouncementButton />
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <Card padded={false} className="overflow-hidden">
          {announcements.length === 0 ? (
            <EmptyState
              icon={<Megaphone className="h-5 w-5" />}
              title={t("admin.announcements.empty")}
            />
          ) : (
            <div className="divide-y divide-border">
              {announcements.map((announcement) => {
                const state = announcementState(announcement, now);
                const hasWindow = Boolean(announcement.startsAt || announcement.endsAt);
                return (
                  <article
                    key={announcement.id}
                    className="flex min-w-0 flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <h3 className="min-w-0 break-words text-sm font-medium text-foreground">
                        {announcement.title}
                      </h3>
                      {announcement.pinned && (
                        <Badge tone="primary">{t("announcements.pinnedBadge")}</Badge>
                      )}
                    </div>
                    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 sm:justify-end">
                      <LevelBadge level={announcement.level} />
                      <Badge tone={STATE_TONE[state]}>
                        {t(`admin.announcements.state.${state}`)}
                      </Badge>
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                        <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {hasWindow ? (
                          <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span>
                              {announcement.startsAt
                                ? formatDate(announcement.startsAt, timeZone)
                                : "—"}
                            </span>
                            <span aria-hidden="true">→</span>
                            <span>
                              {announcement.endsAt
                                ? formatDate(announcement.endsAt, timeZone)
                                : t("admin.announcements.noWindow")}
                            </span>
                          </span>
                        ) : (
                          <span>{t("admin.announcements.noWindow")}</span>
                        )}
                      </span>
                      <AnnouncementActions announcement={announcement} />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </Card>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
