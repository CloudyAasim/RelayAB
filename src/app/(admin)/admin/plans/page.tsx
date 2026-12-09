/**
 * app/(admin)/admin/plans/page.tsx
 *
 * Subscription plans (MiniMax Token Plan / M Plan and friends), listed the same
 * way as the other provider kinds: one row each, full editor behind the row
 * actions.
 *
 * A plan is a forwarded upstream, not a routed model table — RelayAB does not
 * know which models it serves or how it prices them, so this page shows the
 * account's addresses and the domain each one answers on, nothing more.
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
import { listAllApiKeys } from "@/lib/db/keys";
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
import { upstreamsOf } from "@/lib/plans/types";
import { ProvidersShell } from "@/components/admin/ProvidersShell";
import { Package } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function PlansPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const { t } = await getT();
  const [plans, keys] = await Promise.all([
    listPlans().then((rows) => rows.map(toPublicPlan)),
    listAllApiKeys(),
  ]);

  // How the plan is actually used: the number of keys bound to it, and how many
  // accounts hold one. Both are needed to read a plan at a glance — ten keys
  // from one account is a different situation from ten accounts with one each.
  const keyCountByPlan = new Map<string, number>();
  const ownersByPlan = new Map<string, Set<string>>();
  for (const key of keys) {
    if (!key.planId) continue;
    keyCountByPlan.set(key.planId, (keyCountByPlan.get(key.planId) ?? 0) + 1);
    const owners = ownersByPlan.get(key.planId) ?? new Set<string>();
    owners.add(key.userId);
    ownersByPlan.set(key.planId, owners);
  }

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
          <Table bare>
            <THead>
              <TR>
                <TH>{t("admin.plans.name")}</TH>
                <TH>{t("admin.plans.kind")}</TH>
                <TH>{t("admin.plans.baseUrl")}</TH>
                <TH>{t("admin.plans.endpoint")}</TH>
                <TH className="hidden text-right lg:table-cell">{t("admin.plans.keys")}</TH>
                <TH className="hidden text-right xl:table-cell">{t("admin.plans.owners")}</TH>
                <TH>{t("dashboard.table.status")}</TH>
                <TH className="w-40 text-right">{t("common.actions")}</TH>
              </TR>
            </THead>
            <TBody>
              {plans.map((p) => (
                <TR key={p.id} tone={p.enabled ? "ok" : "neutral"}>
                  <TD>
                    {/* The plan ledger is one merged report now, so there is no
                        per-plan section to anchor to; this table already shows
                        each plan's own key and owner counts. */}
                    <Link
                      href="/admin/usage?billing=plan"
                      className="flex items-center gap-2 font-medium text-foreground hover:underline"
                    >
                      {p.name}
                    </Link>
                    <div className="font-mono text-xs text-muted-foreground">{p.id}</div>
                  </TD>
                  <TD>
                    <Badge tone="neutral">{t(`admin.plans.kind.${p.kind}`)}</Badge>
                  </TD>
                  <TD className="text-muted-foreground">
                    {/* One line per address, in binding order, so the two
                        columns read as pairs. Truncated like the providers
                        table: a vendor URL with a version path was setting
                        the width of the whole list. */}
                    {upstreamsOf(p).map((u) => (
                      <div
                        key={u.id}
                        className="max-w-[18rem] truncate font-mono text-xs"
                        title={u.baseUrl}
                      >
                        {u.baseUrl}
                      </div>
                    ))}
                  </TD>
                  <TD className="text-muted-foreground">
                    {upstreamsOf(p).map((u) => {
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
                  <TD className="hidden text-right font-mono tabular-nums lg:table-cell">
                    {keyCountByPlan.get(p.id) ?? 0}
                  </TD>
                  <TD className="hidden text-right font-mono tabular-nums xl:table-cell">
                    {ownersByPlan.get(p.id)?.size ?? 0}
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