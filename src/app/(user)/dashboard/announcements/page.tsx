import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listPublishedAnnouncements } from "@/lib/db/announcements";
import { announcementState } from "@/lib/announcements/types";
import { getT } from "@/lib/i18n/server";
import { timezoneToIana } from "@/lib/timezone";
import { formatDate } from "@/lib/utils";
import { SectionPageLayout } from "@/components/layouts";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/Table";
import { LevelChip } from "@/components/announcements/level";
import { ArrowRight, Megaphone, Pin } from "lucide-react";
import Link from "next/link";
import { announcementHref } from "@/lib/announcements/links";

export const dynamic = "force-dynamic";

export default async function AnnouncementsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { t } = await getT();
  const timeZone = timezoneToIana(user.timezone);
  const now = new Date();
  const announcements = await listPublishedAnnouncements(now);

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("announcements.title")}</SectionPageLayout.Title>
      <SectionPageLayout.Content>
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          {announcements.length === 0 ? (
            <EmptyState
              icon={<Megaphone className="h-5 w-5" />}
              title={t("announcements.empty")}
            />
          ) : (
            <div className="divide-y divide-border">
              {announcements.map((announcement) => {
                const live = announcementState(announcement, now) === "live";
                return (
                  <article
                    key={announcement.id}
                    className="flex min-w-0 flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                  >
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <h3 className="min-w-0 break-words text-sm font-medium text-foreground">
                          {announcement.title}
                        </h3>
                        <LevelChip
                          level={announcement.level}
                          label={t(`announcements.level.${announcement.level}`)}
                        />
                        {announcement.pinned && (
                          <Badge tone="primary">
                            <Pin className="h-3 w-3" aria-hidden="true" />
                            {t("announcements.pinnedBadge")}
                          </Badge>
                        )}
                        <Badge tone={live ? "success" : "neutral"}>
                          {live
                            ? t("admin.announcements.state.live")
                            : t("announcements.ended")}
                        </Badge>
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                        <span>
                          {t("announcements.posted", {
                            date: formatDate(announcement.createdAt, timeZone),
                          })}
                        </span>
                        {live && announcement.endsAt && (
                          <span>
                            {t("announcements.until", {
                              date: formatDate(announcement.endsAt, timeZone),
                            })}
                          </span>
                        )}
                      </p>
                    </div>
                    <Link
                      href={announcementHref(announcement.id)}
                      className="inline-flex shrink-0 items-center gap-1 self-start text-sm font-medium text-primary underline-offset-4 hover:underline sm:self-center"
                    >
                      {t("announcements.read")}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
