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
import { DataTable } from "@/components/shared/DataTable";
import { MobileRowDetail, DetailItem } from "@/components/shared/MobileRowDetail";
import { StatusTag } from "@/components/shared/StatusTag";
import { Badge } from "@/components/ui/Badge";
import { ProvidersShell } from "@/components/admin/ProvidersShell";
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
  const services = (await listPlans())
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
      actions={<CreateOtherProviderButton providers={providerOptions} />}
    >
      <Card padded={false} className="overflow-hidden">
        {services.length === 0 ? (
          <div className="p-4 sm:p-6">
            <EmptyState
              icon={<Languages className="h-5 w-5" />}
              title={t("admin.otherProviders.empty.title")}
              description={t("admin.otherProviders.empty.description")}
            />
          </div>
        ) : (
          <DataTable bare className="admin-stack">
            <THead>
              <TR>
                <TH>{t("admin.plans.name")}</TH>
                <TH>{t("admin.plans.localType")}</TH>
                <TH>{t("admin.plans.localModel")}</TH>
                <TH>{t("admin.plans.pool")}</TH>
                <TH>{t("dashboard.table.status")}</TH>
                <TH className="w-40">{t("common.actions")}</TH>
              </TR>
            </THead>
            <TBody>
              {services.map((service) => (
                <TR key={service.id}>
                  <TD data-role="name">
                    <Link
                      href="/admin/usage?billing=plan"
                      className="flex items-center gap-2 font-medium text-foreground hover:underline"
                    >
                      {service.name}
                    </Link>
                    <div className="font-mono text-xs text-muted-foreground">{service.id}</div>
                  </TD>
                  <TD data-secondary>
                    <Badge tone="neutral">
                      {t(`admin.plans.localType.${localPlanTypeOf(service.localType)}`)}
                    </Badge>
                  </TD>
                  <TD data-secondary className="hidden text-muted-foreground md:table-cell">
                    <div
                      className="max-w-[18rem] truncate font-mono text-xs"
                      title={service.localModel ?? ""}
                    >
                      {service.localModel}
                    </div>
                  </TD>
                  <TD data-secondary className="hidden text-muted-foreground md:table-cell">
                    {(() => {
                      const lines = (service.pool ?? []).map((entry) => {
                        const provider = providerNames.get(entry.providerId) ?? entry.providerId;
                        return `${provider} · ${entry.model}${
                          entry.weight !== 1 ? ` ×${entry.weight}` : ""
                        }`;
                      });
                      if (lines.length === 0) return <span className="text-xs">—</span>;
                      // One line, however many models the pool holds: a table
                      // row must not grow with the pool. The rest stay in the
                      // badge's tooltip and the editor.
                      const full = lines.join("\n");
                      return (
                        <div className="flex max-w-[16rem] items-center gap-1.5">
                          <span
                            className="min-w-0 flex-1 truncate font-mono text-xs"
                            title={full}
                          >
                            {lines[0]}
                          </span>
                          {lines.length > 1 && (
                            <Badge tone="neutral" className="shrink-0" title={full}>
                              +{lines.length - 1}
                            </Badge>
                          )}
                        </div>
                      );
                    })()}
                  </TD>
                  <TD data-role="status">
                    <StatusTag tone={service.enabled ? "success" : "neutral"}>
                      {service.enabled
                        ? t("dashboard.status.enabled")
                        : t("dashboard.status.disabled")}
                    </StatusTag>
                  </TD>
                  <TD className="" data-role="actions">
                    <OtherProviderActions plan={service} providers={providerOptions} />
                  </TD>
                <MobileRowDetail>
                  <DetailItem label={t("admin.plans.localType")}>{t(`admin.plans.localType.${localPlanTypeOf(service.localType)}`)}</DetailItem>
                  <DetailItem label={t("admin.plans.localModel")}>{service.localModel || "—"}</DetailItem>
                  <DetailItem label={t("admin.plans.pool")}>{(service.pool ?? []).length === 0 ? "—" : t("admin.groups.countSelected", { count: (service.pool ?? []).length })}</DetailItem>
                </MobileRowDetail>
                </TR>
              ))}
            </TBody>
          </DataTable>
        )}
      </Card>
    </ProvidersShell>
  );
}
