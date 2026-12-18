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
 * A local plan is the other shape: it names a model of its own and spreads
 * calls over a pool of this deployment's providers, so its row shows that model
 * name and the pool instead of an address.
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
import { Badge } from "@/components/ui/Badge";
import { CreatePlanButton } from "./CreatePlanButton";
import { PlanActions } from "./PlanActions";
import { getT } from "@/lib/i18n/server";
import {
  isLocalPlan,
  upstreamsOf,
  type PlanProviderOption,
} from "@/lib/plans/types";
import { ProvidersShell } from "@/components/admin/ProvidersShell";
import { Package } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function PlansPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const { t } = await getT();
  const plans = (await listPlans()).map(toPublicPlan);
  // Fresh read: the editor must see a provider created moments ago, and the
  // cached list could still be answering with the state before that write.
  const providerOptions: PlanProviderOption[] = (await listProvidersFresh()).map((p) => ({
    id: p.id,
    name: p.name,
    enabled: p.enabled,
    models: Object.keys(p.modelMapping),
  }));
  const providerNames = new Map(providerOptions.map((p) => [p.id, p.name]));
  const hasLocal = plans.some(isLocalPlan);

  return (
    <ProvidersShell active="plans" actions={<CreatePlanButton providers={providerOptions} />}>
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
                <TH>
                  {hasLocal ? t("admin.plans.modelOrBaseUrl") : t("admin.plans.baseUrl")}
                </TH>
                <TH>
                  {hasLocal ? t("admin.plans.endpointOrPool") : t("admin.plans.endpoint")}
                </TH>
                <TH>{t("dashboard.table.status")}</TH>
                <TH className="w-40">{t("common.actions")}</TH>
              </TR>
            </THead>
            <TBody>
              {plans.map((p) => {
                const local = isLocalPlan(p);
                return (
                  <TR key={p.id}>
                    <TD>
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
                    <TD>
                      <Badge tone="neutral">{t(`admin.plans.kind.${p.kind}`)}</Badge>
                    </TD>
                    <TD className="text-muted-foreground">
                      {local ? (
                        <div
                          className="max-w-[18rem] truncate font-mono text-xs"
                          title={p.localModel ?? ""}
                        >
                          {p.localModel}
                        </div>
                      ) : (
                        /* One line per address, in binding order, so the two
                           columns read as pairs. Truncated like the providers
                           table: a vendor URL with a version path was setting
                           the width of the whole list. */
                        upstreamsOf(p).map((u) => (
                          <div
                            key={u.id}
                            className="max-w-[18rem] truncate font-mono text-xs"
                            title={u.baseUrl}
                          >
                            {u.baseUrl}
                          </div>
                        ))
                      )}
                    </TD>
                    <TD className="text-muted-foreground">
                      {local
                        ? (p.pool ?? []).map((entry) => {
                            const provider = providerNames.get(entry.providerId) ?? entry.providerId;
                            const line = `${provider} · ${entry.model}${
                              entry.weight !== 1 ? ` ×${entry.weight}` : ""
                            }`;
                            return (
                              <div
                                key={entry.id}
                                className="max-w-[16rem] truncate font-mono text-xs"
                                title={line}
                              >
                                {line}
                              </div>
                            );
                          })
                        : upstreamsOf(p).map((u) => {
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
                    <TD>
                      <Badge tone={p.enabled ? "success" : "neutral"}>
                        {p.enabled
                          ? t("dashboard.status.enabled")
                          : t("dashboard.status.disabled")}
                      </Badge>
                    </TD>
                    <TD>
                      <PlanActions plan={p} providers={providerOptions} />
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </ProvidersShell>
  );
}
