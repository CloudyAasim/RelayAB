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
import { StatusTag } from "@/components/shared/StatusTag";
import { Badge } from "@/components/ui/Badge";
import { CreatePlanButton } from "./CreatePlanButton";
import { PlanActions } from "./PlanActions";
import { getT } from "@/lib/i18n/server";
import { isLocalPlan } from "@/lib/plans/types";
import { ProvidersShell } from "@/components/admin/ProvidersShell";
import { ProviderWorkspace } from "@/components/shared/ProviderWorkspace";
import { ProviderDetailFrame } from "@/components/shared/ProviderDetailFrame";
import { Package } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function PlansPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const { t } = await getT();
  // 其它服务商 records share this table behind the scenes, but they are edited
  // on their own tab and are not subscription plans.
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
            <ProviderDetailFrame
              key={p.id}
              name={p.name}
              status={
                <StatusTag tone={p.enabled ? "success" : "neutral"}>
                  {p.enabled ? t("dashboard.status.enabled") : t("dashboard.status.disabled")}
                </StatusTag>
              }
              actions={<PlanActions plan={p} />}
              addressLabel={t("admin.plans.baseUrl")}
              address={p.upstreams[0]?.baseUrl}
              keyLabel={t("admin.providers.ws.key")}
              keyConfigured={configured.has(p.id)}
              keyConfiguredText={t("admin.providers.ws.keyConfigured")}
              keyMissingText={t("admin.providers.ws.keyMissing")}
            >
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">{t("admin.plans.kind")}</p>
                <Badge tone="neutral">{t(`admin.plans.kind.${p.kind}`)}</Badge>
                <p className="text-xs font-medium text-muted-foreground">{t("admin.plans.endpoint")}</p>
                <div className="flex flex-wrap gap-1">
                  {p.upstreams.map((u) => (
                    <code key={u.id} className="break-all rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{u.host ? `https://${u.host}/v1` : t("admin.plans.upstream.catchAll")}</code>
                  ))}
                </div>
              </div>
            </ProviderDetailFrame>,
          ]),
        )}
      />
    </ProvidersShell>
  );
}
