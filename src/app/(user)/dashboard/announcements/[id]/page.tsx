import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getPublishedAnnouncement, toPublicAnnouncement } from "@/lib/db/announcements";
import { announcementState } from "@/lib/announcements/types";
import { getT } from "@/lib/i18n/server";
import { timezoneToIana } from "@/lib/timezone";
import { formatDate } from "@/lib/utils";
import { SectionPageLayout } from "@/components/layouts";
import { Badge } from "@/components/ui/Badge";
import { buttonVariants } from "@/components/ui/Button";
import { AnnouncementMarkdown } from "@/components/announcements/AnnouncementMarkdown";
import { LevelChip } from "@/components/announcements/level";
import { ANNOUNCEMENTS_HREF } from "@/lib/announcements/links";
import Link from "next/link";
import { ArrowLeft, Pin } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AnnouncementDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { id } = await params;
  const now = new Date();
  const row = await getPublishedAnnouncement(id, now);
  if (!row) notFound();

  const { t } = await getT();
  const timeZone = timezoneToIana(user.timezone);
  const announcement = toPublicAnnouncement(row);
  const live = announcementState(row, now) === "live";

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{announcement.title}</SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <Link
          href={ANNOUNCEMENTS_HREF}
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          {t("announcements.back")}
        </Link>
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <article className="min-w-0 max-w-3xl">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-border pb-3">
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
              {live ? t("admin.announcements.state.live") : t("announcements.ended")}
            </Badge>
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground sm:ml-auto">
              <time dateTime={announcement.createdAt}>
                {t("announcements.posted", {
                  date: formatDate(announcement.createdAt, timeZone),
                })}
              </time>
              {live && announcement.endsAt && (
                <time dateTime={announcement.endsAt}>
                  {t("announcements.until", {
                    date: formatDate(announcement.endsAt, timeZone),
                  })}
                </time>
              )}
            </span>
          </div>
          <AnnouncementMarkdown
            body={announcement.body}
            className="mt-4 max-w-[75ch] break-words [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_table]:block [&_table]:overflow-x-auto"
          />
        </article>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
