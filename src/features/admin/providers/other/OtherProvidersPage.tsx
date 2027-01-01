/**
 * app/(admin)/admin/other-providers/page.tsx
 *
 * The 其它 provider tab: high-concurrency translation services.
 *
 * These used to be a third kind inside 套餐. They are not a subscription
 * account forwarded verbatim — they expose a model name of their own and spread
 * calls over this deployment's providers — so they belong beside 文本 / 媒体 /
 * 搜索 as another provider category. The records stay in the plans table (a
 * local plan behind the scenes) because that is what the key, routing and usage
 * paths already understand.
 */
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listPlans, toPublicPlan } from "@/lib/db/plans";
import { listProvidersFresh } from "@/lib/db/providers";
import { Card } from "@/components/ui/Card";
import {
  Table,
  THead,
  TBody,
  TR,
  TH,
  TD,
  EmptyState,
} from "@/components/ui/Table";
import { StatusTag } from "@/components/shared/StatusTag";
import { Badge } from "@/components/ui/Badge";
import { ProvidersShell } from "@/components/admin/ProvidersShell";
import { ProviderWorkspace } from "@/components/shared/ProviderWorkspace";
import { ProviderDetailFrame } from "@/components/shared/ProviderDetailFrame";
import { getT } from "@/lib/i18n/server";
import { isLocalPlan, localPlanTypeOf, type PlanProviderOption } from "@/lib/plans/types";
import { CreateOtherProviderButton } from "./CreateOtherProviderButton";
import { OtherProviderActions } from "./OtherProviderActions";
import { Languages } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function OtherProvidersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const { t } = await getT();
  const rawPlans = await listPlans();
  const configured = new Set(rawPlans.filter((r) => Boolean(r.encryptedApiKey)).map((r) => r.id));
  const services = rawPlans
    .map(toPublicPlan)
    .filter(isLocalPlan);
  const providerOptions: PlanProviderOption[] = (await listProvidersFresh()).map((p) => ({
    id: p.id,
    name: p.name,
    enabled: p.enabled,
    models: Object.keys(p.modelMapping),
  }));
  const providerNames = new Map(providerOptions.map((p) => [p.id, p.name]));

  return (
    <ProvidersShell
      active="others"
          >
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
            <ProviderDetailFrame
              key={service.id}
              name={service.name}
              status={
                <StatusTag tone={service.enabled ? "success" : "neutral"}>
                  {service.enabled ? t("dashboard.status.enabled") : t("dashboard.status.disabled")}
                </StatusTag>
              }
              actions={<OtherProviderActions plan={service} providers={providerOptions} />}
              addressLabel={t("admin.plans.localModel")}
              address={service.localModel}
              keyLabel={t("admin.providers.ws.key")}
              keyConfigured={configured.has(service.id)}
              keyConfiguredText={t("admin.providers.ws.keyConfigured")}
              keyMissingText={t("admin.providers.ws.keyMissing")}
            >
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">{t("admin.plans.localType")}</p>
                <Badge tone="neutral">{t(`admin.plans.localType.${localPlanTypeOf(service.localType)}`)}</Badge>
                <p className="text-xs font-medium text-muted-foreground">{t("admin.plans.pool")}</p>
                {(() => {
                  const lines = (service.pool ?? []).map((entry) => {
                    const provider = providerNames.get(entry.providerId) ?? entry.providerId;
                    return `${provider} · ${entry.model}${entry.weight !== 1 ? ` ×${entry.weight}` : ""}`;
                  });
                  if (lines.length === 0) return <span className="text-xs text-muted-foreground">—</span>;
                  return (
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="min-w-0 flex-1 truncate font-mono text-xs" title={lines.join("\n")}>{lines[0]}</span>
                      {lines.length > 1 && (
                        <Badge tone="neutral" className="shrink-0" title={lines.join("\n")}>+{lines.length - 1}</Badge>
                      )}
                    </div>
                  );
                })()}
              </div>
            </ProviderDetailFrame>,
          ]),
        )}
      />
    </ProvidersShell>
  );
}
