import { UserDocsScreen } from "./UserDocsScreen";
import { USER_DOC_DEFAULT } from "@/lib/docs/sections";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("docs.title") };
}
export const dynamic = "force-dynamic";

export default async function DocsPage() {
  return <UserDocsScreen basePath="/dashboard/docs" section={USER_DOC_DEFAULT} />;
}
