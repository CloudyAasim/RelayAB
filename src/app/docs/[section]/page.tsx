import { notFound } from "next/navigation";
import { PublicDocsFrame } from "@/components/docs/PublicDocsFrame";
import { resolveUserDocId } from "@/lib/docs/sections";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("docs.title") };
}

export default async function PublicDocsSectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<{ p?: string | string[] }>;
}) {
  const { section } = await params;
  const sp = await searchParams;
  // The parameters guide pages within itself, so the page on screen travels in
  // the query: `/docs/parameters?p=voices-korean`. Read on the server so a deep
  // link opens that page rather than page one and then jumping to it.
  const page = Array.isArray(sp.p) ? sp.p[0] : sp.p;
  // Old slugs of merged chapters (`openai`, `anthropic`, `endpoints`, ...)
  // resolve to the page that absorbed them, so existing bookmarks keep working.
  const resolved = resolveUserDocId(section);
  if (!resolved) notFound();
  // The document is one page; the slug only chooses which guide opens, so a
  // link to a chapter is still a link to a chapter. The catalogue is not
  // repeated here — the frame decides it, the same as on the index.
  return <PublicDocsFrame basePath="/docs" section={resolved} initialPage={page ?? null} />;
}
