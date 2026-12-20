import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { SectionPageLayout } from "@/components/layouts";
import { AdminDocsScreen } from "../AdminDocsScreen";
import { ADMIN_DOC_DEFAULT, resolveAdminDocId } from "@/lib/docs/sections";

export const dynamic = "force-dynamic";

export default async function AdminDocsSectionPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");
  const { section } = await params;
  // This route streams (the /admin segment has a loading boundary), so a thrown
  // notFound() would render the 404 body with an already-sent 200. Send people
  // back to the docs index instead — a stale slug is a bookmark, not an error.
  const resolved = resolveAdminDocId(section);
  if (!resolved) redirect(`/admin/docs/${ADMIN_DOC_DEFAULT}`);
  const { t } = await getT();

  return (
    <SectionPageLayout className="space-y-3">
      <SectionPageLayout.Title>{t("admin.docs.title")}</SectionPageLayout.Title>
      <SectionPageLayout.Description>{t("admin.docs.subtitle")}</SectionPageLayout.Description>
      <SectionPageLayout.Content>
        <AdminDocsScreen section={resolved} />
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
