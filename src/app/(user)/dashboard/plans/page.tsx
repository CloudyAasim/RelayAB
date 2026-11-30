/**
 * The plans an account may use, and the URL to reach each of them.
 *
 * Plans are configured by an operator under Providers → Plans and handed to an
 * account from the admin user editor; this page is the other end of that
 * grant — it is the only place a user can learn the address to put in a
 * client. Read straight from the database rather than through a `/v1` route:
 * `dashboard/models` does the same, and a second endpoint would only duplicate
 * the filtering below.
 */
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getUserById } from "@/lib/db/users";
import { listPlans } from "@/lib/db/plans";
import { getT } from "@/lib/i18n/server";
import { resolvePublicUrl } from "@/lib/public-url";
import { SectionPageLayout } from "@/components/layouts";
import { EmptyState } from "@/components/ui/Table";
import { Package } from "lucide-react";
import { PlanCard } from "./PlanCard";

export const dynamic = "force-dynamic";

export default async function PlansPage() {
  const sessionUser = await getCurrentUser();
  if (!sessionUser) redirect("/login");

  const [{ t }, fullUser, plans, base] = await Promise.all([
    getT(),
    getUserById(sessionUser.id),
    listPlans({ enabledOnly: true }),
    resolvePublicUrl(),
  ]);

  // Same semantics as `allowedModels` / `allowedSearchProviders`: an empty list
  // is "no extra restriction", not "nothing at all" — an operator who never
  // touched the setting must not silently lose the plans they configured.
  const allowed = fullUser?.allowedPlans ?? [];
  const visible = plans.filter((p) => allowed.length === 0 || allowed.includes(p.id));

  const kindLabels: Record<string, string> = {
    minimax: t("admin.plans.kind.minimax"),
    custom: t("admin.plans.kind.custom"),
  };

  const cardLabels = {
    baseUrl: t("dashboard.plans.baseUrl"),
    copy: t("common.copy"),
    copied: t("docs.copy.copied"),
    copyFailed: t("docs.copy.failed"),
  };
  const hint = t("dashboard.plans.hint");

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("dashboard.plans.title")}</SectionPageLayout.Title>
      <SectionPageLayout.Description>
        {t("dashboard.plans.desc")}
      </SectionPageLayout.Description>
      <SectionPageLayout.Content>
        {visible.length === 0 ? (
          <EmptyState
            icon={<Package className="h-5 w-5" />}
            title={t("dashboard.plans.empty.title")}
            description={t("dashboard.plans.empty.desc")}
          />
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              {visible.map((plan) => (
                <PlanCard
                  key={plan.id}
                  name={plan.name}
                  kindLabel={kindLabels[plan.kind] ?? plan.kind}
                  url={`${base}/v1/plans/${plan.id}`}
                  hint={hint}
                  labels={cardLabels}
                />
              ))}
            </div>
            {/* Stated once for the whole page: it is a property of every plan,
                and repeating it on each card would bury the URL. */}
            <p className="mt-4 text-xs text-muted-foreground">{t("docs.plans.billing")}</p>
          </>
        )}
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
