/**
 * The plans an account may use — what is left, and the addresses to call.
 *
 * A plan used to be reached at `/v1/plans/<planId>/…`, with the id in the URL.
 * That put the plan's identity into the address, so a client configured for one
 * plan could not be pointed at another without editing the URL, and the page
 * had to hand out a different base per card.
 *
 * Now the *key* names the plan and the *domain* names the upstream. A vendor
 * splits its own protocol across hosts (MiniMax: `agent.minimax.cn` for Code
 * traffic, `api.minimaxi.com` for plain API traffic), so one plan may be bound
 * to several of this deployment's domains, each forwarded verbatim to the
 * address that domain is bound to. This page therefore does three things: it
 * shows how much of each plan is left (read from the vendor, because the
 * subscription is what the user is paying for), it lets the account mint the
 * key that selects the plan, and it lists every base URL to paste into a
 * client.
 */
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getUserById } from "@/lib/db/users";
import { listPlans } from "@/lib/db/plans";
import { listApiKeysByUser } from "@/lib/db/keys";
import { readPlanQuota } from "@/lib/plans/quota";
import { sumPlanUsage, type PlanUsageSummary } from "@/lib/plans/usage";
import { resolveRange } from "@/lib/usage/report";
import { timezoneOffsetMinutes } from "@/lib/timezone";
import { upstreamsOf } from "@/lib/plans/types";
import { getT } from "@/lib/i18n/server";
import { resolvePublicUrl } from "@/lib/public-url";
import { SectionPageLayout } from "@/components/layouts";
import { EmptyState } from "@/components/ui/Table";
import { Package } from "lucide-react";
import {
  PlanCard,
  type PlanKeyView,
  type PlanQuotaView,
  type PlanUsageView,
} from "./PlanCard";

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

  // Plan keys are listed per plan, here and nowhere else. Plan usage is summed
  // from the vendor's own counts (see lib/plans/usage.ts) and does not touch the
  // relay's credits.
  const tzOffsetMinutes = timezoneOffsetMinutes(sessionUser.timezone);
  const rangeOf = (key: "today" | "7d" | "all") =>
    resolveRange({ key, tzOffsetMinutes });

  const planKeyIds = new Map<string, string[]>();
  const planKeyViews = new Map<string, PlanKeyView[]>();
  await Promise.all(
    visible.map(async (plan) => {
      const { keys } = await listApiKeysByUser(sessionUser.id, {
        planId: plan.id,
        limit: 200,
      });
      planKeyIds.set(plan.id, keys.map((k) => k.id));
      planKeyViews.set(
        plan.id,
        keys.map((k) => ({
          id: k.id,
          label: k.label,
          prefix: k.keyPrefix,
          enabled: k.enabled,
          createdAt: k.createdAt,
          lastUsedAt: k.lastUsedAt ?? null,
          expiresAt: k.expiresAt ?? null,
        })),
      );
    }),
  );

  const planUsage = new Map<string, PlanUsageView>();
  await Promise.all(
    visible.map(async (plan) => {
      const ids = planKeyIds.get(plan.id) ?? [];
      const [today, week, all] = await Promise.all([
        sumPlanUsage(ids, rangeOf("today")),
        sumPlanUsage(ids, rangeOf("7d")),
        sumPlanUsage(ids),
      ]);
      planUsage.set(plan.id, { today, week, all });
    }),
  );

  // Quotas are read concurrently: one vendor round trip each, and a slow plan
  // should not delay the cards that already answered.
  const quotas = await Promise.all(
    visible.map(async (plan) => {
      const q = await readPlanQuota(plan);
      return [plan.id, q] as const;
    }),
  );
  const quotaByPlan = new Map<string, PlanQuotaView>(
    quotas.map(([id, q]) => [
      id,
      {
        ok: q.ok,
        path: q.path,
        windows: q.windows,
        unparsed: q.unparsed,
        rawBody: q.rawBody,
        error: q.error,
      },
    ]),
  );

  const kindLabels: Record<string, string> = {
    minimax: t("admin.plans.kind.minimax"),
    custom: t("admin.plans.kind.custom"),
  };

  const cardLabels = {
    copy: t("common.copy"),
    copied: t("docs.copy.copied"),
    copyFailed: t("docs.copy.failed"),
    quotaTitle: t("dashboard.plans.quotaTitle"),
    interval: t("dashboard.plans.quotaInterval"),
    weekly: t("dashboard.plans.quotaWeekly"),
    resetsAt: t("dashboard.plans.quotaResets"),
    quotaUnavailable: t("dashboard.plans.quotaUnavailable"),
    quotaRaw: t("dashboard.plans.quotaRaw"),
    keyTitle: t("dashboard.plans.keyTitle"),
    createKey: t("dashboard.plans.createKey"),
    creating: t("dashboard.plans.creatingKey"),
    keyOnce: t("dashboard.plans.keyOnce"),
    keyDone: t("dashboard.plans.keyDone"),
    noKeyYet: t("dashboard.plans.noKeyYet"),
    keyLabel: t("dashboard.plans.keyLabel"),
    usageTitle: t("dashboard.plans.usageTitle"),
    usageFromVendor: t("dashboard.plans.usageFromVendor"),
    usageToday: t("dashboard.plans.usageToday"),
    usage7d: t("dashboard.plans.usage7d"),
    usageAll: t("dashboard.plans.usageAll"),
    usageRequests: t("dashboard.plans.usageRequests"),
    keyEnable: t("dashboard.plans.keyEnable"),
    keyDisable: t("dashboard.plans.keyDisable"),
    keyDelete: t("dashboard.plans.keyDelete"),
    keyDeleteConfirm: t("dashboard.plans.keyDeleteConfirm"),
    keyExpires: t("dashboard.plans.keyExpires"),
    keyLastUsed: t("dashboard.plans.keyLastUsed"),
    keyNeverUsed: t("dashboard.plans.keyNeverUsed"),
    // The vendor keys its windows by internal group names. A reader is not
    // expected to know that `general` means text and `video` means video
    // generation, so each known group is named; an unknown one falls back to
    // the vendor's own word rather than to a blank.
    modelNames: {
      general: t("dashboard.plans.model.general"),
      video: t("dashboard.plans.model.video"),
      text: t("dashboard.plans.model.general"),
      speech: t("dashboard.plans.model.speech"),
      music: t("dashboard.plans.model.music"),
      image: t("dashboard.plans.model.image"),
    },
    notInPlan: t("dashboard.plans.quotaNotInPlan"),
    intervalNotInPlan: t("dashboard.plans.quotaIntervalNotInPlan"),
  };

  const notes = {
    auth: t("docs.plans.auth"),
    billing: t("docs.plans.billing"),
    client: t("dashboard.plans.client"),
  };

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
          <div className="space-y-4">
            {visible.map((plan) => {
              // One base URL per domain the plan answers on. A row without a
              // host is the catch-all: it answers on whichever domain the
              // request arrived at, so it is shown as this deployment's own
              // address rather than inventing a host for it.
              const endpoints = upstreamsOf(plan).map((u) => {
                const url = u.host ? `https://${u.host}/v1` : `${base}/v1`;
                return {
                  label: t("dashboard.plans.baseUrl"),
                  url,
                  example: t("dashboard.plans.example", { url: `${url}/messages` }),
                };
              });

              return (
                <PlanCard
                  key={plan.id}
                  name={plan.name}
                  id={plan.id}
                  kindLabel={kindLabels[plan.kind] ?? plan.kind}
                  quota={quotaByPlan.get(plan.id) ?? null}
                  keyCount={(planKeyViews.get(plan.id) ?? []).length}
                  keys={planKeyViews.get(plan.id) ?? []}
                  usage={planUsage.get(plan.id) ?? null}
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
