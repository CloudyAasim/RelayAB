/**
 * app/(admin)/admin/other-providers/page.tsx
 *
 * The other-provider tab: high-concurrency local services that expose a model
 * name of their own and spread calls over this deployment's providers. The
 * records stay in the plans table (a local plan behind the scenes), but their
 * detail and editor live on this tab.
 */
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listPlans, toPublicPlan } from "@/lib/db/plans";
import { listProvidersFresh } from "@/lib/db/providers";
import { EmptyState } from "@/components/ui/Table";
import { ProvidersShell } from "@/components/admin/ProvidersShell";
import { ProviderWorkspace } from "@/components/shared/ProviderWorkspace";
import { getT } from "@/lib/i18n/server";
import { isLocalPlan, localPlanTypeOf, type PlanProviderOption } from "@/lib/plans/types";
import { CreateOtherProviderButton } from "./CreateOtherProviderButton";
import { OtherProviderDetail } from "./OtherProviderDetail";

export const dynamic = "force-dynamic";

export default async function OtherProvidersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const { t } = await getT();
  const rawPlans = await listPlans();
  const services = rawPlans.map(toPublicPlan).filter(isLocalPlan);
  const providerOptions: PlanProviderOption[] = (await listProvidersFresh()).map((p) => ({
    id: p.id,
    name: p.name,
    enabled: p.enabled,
    models: Object.keys(p.modelMapping),
  }));

  return (
    <ProvidersShell active="others">
      <ProviderWorkspace
        items={services.map((service) => ({
          id: service.id,
          name: service.name,
          enabled: service.enabled,
          meta: t(`admin.plans.localType.${localPlanTypeOf(service.localType)}`),
          icon: "boxes",
        }))}
        addSlot={<CreateOtherProviderButton providers={providerOptions} />}
        empty={<EmptyState title={t("admin.otherProviders.empty.title")} />}
        labels={{
          list: t("admin.providers.ws.list"),
          search: t("admin.providers.ws.search"),
          filter: t("admin.providers.ws.filter"),
          all: t("admin.providers.ws.all"),
          enabled: t("dashboard.status.enabled"),
          disabled: t("dashboard.status.disabled"),
          noMatch: t("admin.providers.ws.noMatch"),
          empty: t("admin.otherProviders.empty.title"),
          back: t("admin.providers.ws.back"),
        }}
        details={Object.fromEntries(
          services.map((service) => [
            service.id,
            <OtherProviderDetail
              key={service.id}
              plan={service}
              providers={providerOptions}
            />,
          ]),
        )}
      />
    </ProvidersShell>
  );
}
