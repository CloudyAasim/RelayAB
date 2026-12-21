import { getT } from "@/lib/i18n/server";
import { resolvePublicUrl } from "@/lib/public-url";
import { UserDocsApp } from "./UserDocsApp";
import { userDocGuides } from "@/lib/docs/custom";
import { getSettings } from "@/lib/db/settings";
import type { ReactNode } from "react";

/**
 * The integration docs: resolve this deployment's public URLs, hand the whole
 * document to the client, and get out of the way.
 *
 * Shared by the public `/docs` surface and the signed-in `/dashboard/docs`
 * surface. Nothing is fetched per chapter any more — see `UserDocsApp` for why
 * that is the fix rather than a preference.
 *
 * The operator's pages are read here, once, and the outline is built with the
 * answer already in hand: a tab for a chapter with nothing in it is the thing
 * that makes custom documentation look bolted on.
 */
export async function IntegrationDocs({
  basePath,
  section,
  initialPage = null,
  docPages,
  catalogue,
  pageTitle,
  pageDescription,
}: {
  basePath: string;
  section: string;
  /** Which page of the parameters guide a deep link names, if any. */
  initialPage?: string | null;
  docPages?: Awaited<ReturnType<typeof getSettings>>["docPages"];
  catalogue?: ReactNode;
  pageTitle?: string;
  pageDescription?: string;
}) {
  const { t } = await getT();
  const base = await resolvePublicUrl();
  const { supportContact } = await getSettings().catch(() => ({ supportContact: undefined }));

  const guides = userDocGuides(t, docPages);

  return (
    <UserDocsApp
      guides={guides}
      initial={section}
      initialPage={initialPage}
      basePath={basePath}
      base={base}
      openaiBase={`${base}/v1`}
      anthropicBase={`${base}/anthropic`}
      catalogue={catalogue}
      parametersLabel={t("docs.guide.parameters")}
      prevChapterLabel={t("docs.chapter.prev")}
      nextChapterLabel={t("docs.chapter.next")}
      outlineLabel={t("docs.sections")}
      copyPageLabel={t("docs.copyPage")}
      copiedLabel={t("docs.copy.copied")}
      copyFailedLabel={t("docs.copy.failed")}
      searchLabel={t("docs.search")}
      searchPlaceholder={t("docs.searchPlaceholder")}
      pageTitle={pageTitle}
      pageDescription={pageDescription}
      supportContact={supportContact}
      supportLabel={t("footer.support")}
    />
  );
}
