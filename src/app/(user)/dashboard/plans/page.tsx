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

  // Unlike models and search services, an empty list here means "no plans":
  // a plan is a paid upstream account the operator hands out one at a time, so
  // the default is nothing until a plan is explicitly granted.
  const allowed = fullUser?.allowedPlans ?? [];
  const visible = plans.filter((p) => allowed.includes(p.id));

  const kindLabels: Record<string, string> = {
    minimax: t("admin.plans.kind.minimax"),
    custom: t("admin.plans.kind.custom"),
  };

  const cardLabels = {
    copy: t("common.copy"),
    copied: t("docs.copy.copied"),
    copyFailed: t("docs.copy.failed"),
  };
  // Shared with the documentation page rather than written twice: a rule that
  // is true of every plan belongs in one place, and the docs already say it.
  const notes = {
    auth: t("docs.plans.auth"),
    billing: t("docs.plans.billing"),
    client: t("dashboard.plans.client"),
  };
  const idLabel = t("dashboard.plans.id");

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
          /*
           * One column, not a two-column grid. The addresses are long and
           * cannot wrap mid-token without becoming unreadable, so side-by-side
           * cards would clip them on anything narrower than a desktop.
           */
          <div className="space-y-4">
            {visible.map((plan) => {
              const openaiUrl = `${base}/v1/plans/${plan.id}`;
              const anthropicUrl = `${openaiUrl}/anthropic`;
              // The probe path is what the admin panel reads for remaining
              // quota; handing it out means the account can check its own
              // allowance instead of asking an operator. Only shown when there
              // is a path to point at — a custom plan may not have one.
              const probe = plan.probePath || (plan.kind === "minimax" ? "/v1/token_plan/remains" : "");
              const quotaUrl = probe
                ? `${openaiUrl}${probe.startsWith("/") ? probe : `/${probe}`}`
                : undefined;

              const endpoints = [
                {
                  label: t("dashboard.plans.openaiBase"),
                  url: openaiUrl,
                  example: t("dashboard.plans.example", { url: `${openaiUrl}/v1/chat/completions` }),
                },
                {
                  label: t("dashboard.plans.anthropicBase"),
                  url: anthropicUrl,
                  example: t("dashboard.plans.example", { url: `${anthropicUrl}/v1/messages` }),
                },
                ...(quotaUrl
                  ? [{ label: t("dashboard.plans.quota"), url: quotaUrl }]
                  : []),
              ];

              return (
                <PlanCard
                  key={plan.id}
                  name={plan.name}
                  id={plan.id}
                  idLabel={idLabel}
                  kindLabel={kindLabels[plan.kind] ?? plan.kind}
                  endpoints={endpoints}
                  labels={cardLabels}
                  notes={notes}
                />
              );
            })}
          </div>
        )}
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
