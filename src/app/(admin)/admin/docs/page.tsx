import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { AdminDocsScreen } from "./AdminDocsScreen";
import { ADMIN_DOC_DEFAULT } from "@/lib/docs/sections";

export const dynamic = "force-dynamic";

/** Admin-only operator reference, rendered by the shared docs reader. */
export default async function AdminDocsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  return <AdminDocsScreen section={ADMIN_DOC_DEFAULT} />;
}
