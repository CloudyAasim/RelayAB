/**
 * The admin reference, rendered by the same reader as the user guide.
 *
 * The admin docs used to have their own shell (DocsShell) while the user guide
 * had another (UserDocsApp): two outlines, two copy buttons, two sets of
 * prev/next, and two ideas of how a chapter is opened. They are the same kind
 * of page, so they are now the same component — the admin guide is one guide
 * whose chapters carry their rendered bodies.
 */
import { getT } from "@/lib/i18n/server";
import { UserDocsApp } from "@/components/docs/UserDocsApp";
import { ADMIN_GUIDE_CHAPTERS, adminDocSections, type AdminDocId, type GuideId } from "@/lib/docs/sections";
import { AdminDocsContent } from "./AdminDocsContent";
import { AdminDocsContentConcise } from "./AdminDocsContentConcise";

export async function AdminDocsScreen({
  section,
  basePath = "/admin/docs",
}: {
  section: AdminDocId;
  basePath?: string;
}) {
  const { t } = await getT();
  const chapters = adminDocSections(t).map((entry) => ({
    ...entry,
    content: <AdminDocsContent section={entry.id as AdminDocId} t={t} />,
    conciseContent: <AdminDocsContentConcise section={entry.id as AdminDocId} t={t} />,
  }));
  const guideLabels: Record<GuideId, string> = {
    tutorials: t("docs.guide.tutorials"),
    "how-to": t("docs.guide.howto"),
    reference: t("docs.guide.reference"),
    explanation: t("docs.guide.explanation"),
  };
  const guideOrder: GuideId[] = ["tutorials", "how-to", "reference", "explanation"];
  const guides = guideOrder.map((id) => {
    const guideChapters = ADMIN_GUIDE_CHAPTERS[id]
      .map((chapterId) => chapters.find((c) => c.id === chapterId))
      .filter((c): c is (typeof chapters)[number] => Boolean(c));
    return {
      id,
      label: guideLabels[id],
      countLabel: t("docs.guide.chapters", { n: guideChapters.length }),
      chapters: guideChapters,
      pages: [],
    };
  });

  return (
    <UserDocsApp
      guides={guides}
      initial={section}
      initialPage={null}
      basePath={basePath}
      base=""
      openaiBase=""
      anthropicBase=""
      catalogue={null}
      prevChapterLabel={t("docs.chapter.prev")}
      nextChapterLabel={t("docs.chapter.next")}
      outlineLabel={t("docs.sections")}
      copyPageLabel={t("docs.copyPage")}
      copiedLabel={t("docs.copy.copied")}
      copyFailedLabel={t("docs.copy.failed")}
      searchLabel={t("docs.search")}
      searchPlaceholder={t("docs.searchPlaceholder")}
      pageTitle={t("admin.docs.title")}
    />
  );
}
