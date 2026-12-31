/**
 * app/(admin)/admin/plans/page.tsx
 *
 * Subscription plans (MiniMax MPlan and friends), listed the same
 * way as the other provider kinds: one row each, full editor behind the row
 * actions.
 *
 * A passthrough plan is a forwarded upstream, not a routed model table —
 * RelayAB does not know which models it serves or how it prices them, so its
 * row shows the account's addresses and the domain each one answers on.
 *
 * A plan holds several addresses because a vendor splits its own protocol
 * across hosts (MiniMax: `agent.minimax.cn` for Code traffic, `api.minimaxi.com`
 * for plain API traffic). Each row here binds one of this deployment's domains
 * to one such address; a request is forwarded to whichever row its Host names.
 */
import Link from "next/link";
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
import { DataTable } from "@/components/shared/DataTable";
import { MobileRowDetail, DetailItem } from "@/components/shared/MobileRowDetail";
import { StatusTag } from "@/components/shared/StatusTag";
import { Badge } from "@/components/ui/Badge";
import { CreatePlanButton } from "./CreatePlanButton";
import { PlanActions } from "./PlanActions";
import { getT } from "@/lib/i18n/server";
import { isLocalPlan } from "@/lib/plans/types";
import { ProvidersShell } from "@/components/admin/ProvidersShell";
import { Package } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function PlansPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const { t } = await getT();
  // 其它服务商 records share this table behind the scenes, but they are edited
  // on their own tab and are not subscription plans.
  const plans = (await listPlans()).map(toPublicPlan).filter((plan) => !isLocalPlan(plan));

  return (
    <ProvidersShell active="plans" actions={<CreatePlanButton />}>
      {/* `padded={false}` like the users table: the header band is a surface
          of its own, and a gutter around it makes the list look like a box
          floating inside the card. The empty state carries its own padding. */}
      <Card padded={false} className="overflow-hidden">
        {plans.length === 0 ? (
          <div className="p-4 sm:p-6">
            <EmptyState
              icon={<Package className="h-5 w-5" />}
              title={t("admin.plans.empty")}
              description={t("admin.plans.empty.description")}
            />
          </div>
        ) : (
          <DataTable bare className="admin-stack">
            <THead>
              <TR>
                <TH>{t("admin.plans.name")}</TH>
                <TH>{t("admin.plans.kind")}</TH>
                <TH>{t("admin.plans.baseUrl")}</TH>
                <TH>{t("admin.plans.endpoint")}</TH>
                <TH>{t("dashboard.table.status")}</TH>
                <TH className="w-40">{t("common.actions")}</TH>
              </TR>
            </THead>
            <TBody>
              {plans.map((p) => {
                return (
                  <TR key={p.id}>
                    <TD data-role="name">
                      {/* The plan ledger is one merged report, so the name
                          links to that report rather than to a per-plan
                          section. */}
                      <Link
                        href="/admin/usage?billing=plan"
                        className="flex items-center gap-2 font-medium text-foreground hover:underline"
                      >
                        {p.name}
                      </Link>
                      <div className="font-mono text-xs text-muted-foreground">{p.id}</div>
                    </TD>
                    <TD data-secondary>
                      <Badge tone="neutral">{t(`admin.plans.kind.${p.kind}`)}</Badge>
                    </TD>
                    <TD data-secondary className="hidden text-muted-foreground md:table-cell">
                      {/* One line per address, in binding order, so the two
                          columns read as pairs. Truncated like the providers
                          table: a vendor URL with a version path was setting
                          the width of the whole list. */}
                      {p.upstreams.map((u) => (
                        <div
                          key={u.id}
                          className="max-w-[18rem] truncate font-mono text-xs"
                          title={u.baseUrl}
                        >
                          {u.baseUrl}
                        </div>
                      ))}
                    </TD>
                    <TD data-secondary className="hidden text-muted-foreground md:table-cell">
                      {p.upstreams.map((u) => {
                        const endpoint = u.host
                          ? `https://${u.host}/v1`
                          : t("admin.plans.upstream.catchAll");
                        return (
                          <div
                            key={u.id}
                            className="max-w-[16rem] truncate font-mono text-xs"
                            title={endpoint}
                          >
                            {endpoint}
                          </div>
                        );
                      })}
                    </TD>
                    <TD data-role="status">
                      <StatusTag tone={p.enabled ? "success" : "neutral"}>
                        {p.enabled
                          ? t("dashboard.status.enabled")
                          : t("dashboard.status.disabled")}
                      </StatusTag>
                    </TD>
                    <TD className="" data-role="actions">
                      <PlanActions plan={p} />
                    </TD>
                  <MobileRowDetail>
                    <DetailItem label={t("admin.plans.kind")}>{t(`admin.plans.kind.${p.kind}`)}</DetailItem>
                    <DetailItem label={t("admin.plans.baseUrl")}>{p.upstreams.map((u) => u.baseUrl).join(t("common.listSeparator")) || "—"}</DetailItem>
                    <DetailItem label={t("admin.plans.endpoint")}>{p.upstreams.map((u) => (u.host ? `https://${u.host}/v1` : t("admin.plans.upstream.catchAll"))).join(t("common.listSeparator"))}</DetailItem>
                  </MobileRowDetail>
                  </TR>
                );
              })}
            </TBody>
          </DataTable>
        )}
      </Card>
    </ProvidersShell>
  );
}
