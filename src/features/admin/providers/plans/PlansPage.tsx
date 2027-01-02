/**
 * app/(admin)/admin/providers/plans/page.tsx
 *
 * Subscription plans (MiniMax MPlan and friends), listed in the shared
 * provider workspace: a searchable directory plus each plan's real detail
 * (enable switch, edit/probe/delete, the primary upstream address and every
 * Host binding). A passthrough plan is a forwarded upstream, not a routed
 * model table; a local plan is edited on the "other" tab, not here.
 */
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listPlans, toPublicPlan } from "@/lib/db/plans";
import { EmptyState } from "@/components/ui/Table";
import { CreatePlanButton } from "./CreatePlanButton";
import { PlanProviderDetail } from "./PlanProviderDetail";
import { getT } from "@/lib/i18n/server";
import { isLocalPlan } from "@/lib/plans/types";
import { ProvidersShell } from "@/components/admin/ProvidersShell";
import { ProviderWorkspace } from "@/components/shared/ProviderWorkspace";

export const dynamic = "force-dynamic";

export default async function PlansPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const { t } = await getT();
  // Other-provider records share this table behind the scenes, but they are
  // edited on their own tab and are not subscription plans.
  const rawPlans = await listPlans();
  const configured = new Set(rawPlans.filter((r) => Boolean(r.encryptedApiKey)).map((r) => r.id));
  const plans = rawPlans.map(toPublicPlan).filter((plan) => !isLocalPlan(plan));

  return (
    <ProvidersShell active="plans">
      <ProviderWorkspace
        items={plans.map((p) => ({
          id: p.id,
          name: p.name,
          enabled: p.enabled,
          meta: t(`admin.plans.kind.${p.kind}`),
          icon: "package",
        }))}
        addSlot={<CreatePlanButton />}
        empty={<EmptyState title={t("admin.plans.empty")} />}
        labels={{
          list: t("admin.providers.ws.list"),
          search: t("admin.providers.ws.search"),
          filter: t("admin.providers.ws.filter"),
          all: t("admin.providers.ws.all"),
          enabled: t("dashboard.status.enabled"),
          disabled: t("dashboard.status.disabled"),
          noMatch: t("admin.providers.ws.noMatch"),
          empty: t("admin.plans.empty"),
          back: t("admin.providers.ws.back"),
        }}
        details={Object.fromEntries(
          plans.map((p) => [
            p.id,
            <PlanProviderDetail key={p.id} plan={p} keyConfigured={configured.has(p.id)} />,
          ]),
        )}
      />
    </ProvidersShell>
  );
}