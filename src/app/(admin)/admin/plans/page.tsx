/**
 * app/(admin)/admin/plans/page.tsx
 *
 * Subscription plans (MiniMax Token Plan / M Plan and friends), listed the same
 * way as the other provider kinds: one row each, full editor behind the row
 * actions.
 *
 * A plan is a forwarded upstream, not a routed model table — RelayAB does not
 * know which models it serves or how it prices them, so this page shows the
 * account's address and the endpoint clients call, nothing more.
 */
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listPlans, toPublicPlan } from "@/lib/db/plans";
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
import { Badge } from "@/components/ui/Badge";
import { CreatePlanButton } from "./CreatePlanButton";
import { PlanActions } from "./PlanActions";
import { getT } from "@/lib/i18n/server";
import { ProvidersShell } from "@/components/admin/ProvidersShell";
import { Package } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function PlansPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const { t } = await getT();
  const plans = (await listPlans()).map(toPublicPlan);

  return (
    <ProvidersShell active="plans" actions={<CreatePlanButton />}>
      <Card>
        {plans.length === 0 ? (
          <EmptyState
            icon={<Package className="h-5 w-5" />}
            title={t("admin.plans.empty")}
            description={t("admin.plans.empty.description")}
          />
        ) : (
          <Table bare>
            <THead>
              <TR>
                <TH>{t("admin.plans.name")}</TH>
                <TH>{t("admin.plans.kind")}</TH>
                <TH>{t("admin.plans.baseUrl")}</TH>
                <TH>{t("admin.plans.endpoint")}</TH>
                <TH>{t("dashboard.table.status")}</TH>
                <TH className="w-40 text-right">{t("common.actions")}</TH>
              </TR>
            </THead>
            <TBody>
              {plans.map((p) => (
                <TR key={p.id}>
                  <TD>
                    <div className="flex items-center gap-2 font-medium text-foreground">
                      {p.name}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">{p.id}</div>
                  </TD>
                  <TD>
                    <Badge tone="neutral">{t(`admin.plans.kind.${p.kind}`)}</Badge>
                  </TD>
                  <TD className="text-muted-foreground">
                    <code className="text-xs">{p.baseUrl || "—"}</code>
                  </TD>
                  <TD className="text-muted-foreground">
                    {/* The endpoint is the deployment's ordinary `/v1` for
                        every plan — the key, not the URL, picks the account.
                        Showing a per-plan path here would teach the operator
                        the model that was just retired. */}
                    <code className="text-xs">{"/v1"}</code>
                  </TD>
                  <TD>
                    <Badge tone={p.enabled ? "success" : "neutral"}>
                      {p.enabled
                        ? t("dashboard.status.enabled")
                        : t("dashboard.status.disabled")}
                    </Badge>
                  </TD>
                  <TD className="text-right">
                    <PlanActions plan={p} />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </ProvidersShell>
  );
}