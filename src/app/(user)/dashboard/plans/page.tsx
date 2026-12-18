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
import { formatUsageMetric, resolveRange, usagePace } from "@/lib/usage/report";
import { loadUsageReportCached } from "@/lib/usage/load";
import { UsageBarChart } from "@/components/usage/UsageBarChart";
import { UsageViewTabs } from "@/components/usage/UsageViewTabs";
import { timezoneOffsetMinutes, timezoneToIana } from "@/lib/timezone";
import { upstreamsOf, isLocalPlan } from "@/lib/plans/types";
import { getT } from "@/lib/i18n/server";
import { resolvePublicUrl } from "@/lib/public-url";
import { SectionPageLayout } from "@/components/layouts";
import { EmptyState } from "@/components/ui/Table";
import { Package } from "lucide-react";
import { PlanCard, type PlanQuotaView } from "./PlanCard";

export const dynamic = "force-dynamic";

interface PlansPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function PlansPage({ searchParams }: PlansPageProps) {
  const sessionUser = await getCurrentUser();
  if (!sessionUser) redirect("/login");

  const [{ t, locale }, fullUser, plans, base] = await Promise.all([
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
  // relay's credits. The chart and its range picker are the usage page's own
  // components — this page only supplies which keys belong to which plan.
  const tzOffsetMinutes = timezoneOffsetMinutes(sessionUser.timezone);
  const sp = await searchParams;
  const first = (value: string | string[] | undefined) =>
    typeof value === "string" ? value : undefined;
  const range = resolveRange({ key: first(sp.range), tzOffsetMinutes });

  const planKeyIds = new Map<string, string[]>();
  const planKeys = new Map<string, Awaited<ReturnType<typeof listApiKeysByUser>>["keys"]>();
  await Promise.all(
    visible.map(async (plan) => {
      const { keys } = await listApiKeysByUser(sessionUser.id, {
        planId: plan.id,
        limit: 200,
      });
      planKeyIds.set(plan.id, keys.map((k) => k.id));
      planKeys.set(plan.id, keys);
    }),
  );

  const planReports = new Map<string, Awaited<ReturnType<typeof loadUsageReportCached>>>();
  await Promise.all(
    visible.map(async (plan) => {
      const ids = planKeyIds.get(plan.id) ?? [];
      if (ids.length === 0) return;
      planReports.set(
        plan.id,
        await loadUsageReportCached({
          keyIds: ids,
          tzOffsetMinutes,
          range,
          includeUsers: false,
        }),
      );
    }),
  );

  // Quotas are read concurrently: one vendor round trip each, and a slow plan
  // should not delay the cards that already answered. A local plan has no
  // vendor to ask — its card shows no quota panel at all.
  const quotaByPlan = new Map<string, PlanQuotaView>();
  await Promise.all(
    visible
      .filter((plan) => !isLocalPlan(plan))
      .map(async (plan) => {
        const q = await readPlanQuota(plan);
        quotaByPlan.set(plan.id, {
          ok: q.ok,
          path: q.path,
          windows: q.windows,
          unparsed: q.unparsed,
          rawBody: q.rawBody,
        });
      }),
  );

  const kindLabels: Record<string, string> = {
    minimax: t("admin.plans.kind.minimax"),
    custom: t("admin.plans.kind.custom"),
    local: t("admin.plans.kind.local"),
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
    noKeyYet: t("dashboard.plans.noKeyYet"),
    keyLabel: t("dashboard.plans.keyLabel"),
    usageTitle: t("dashboard.plans.usageTitle"),
    keyEnabled: t("dashboard.plans.keyEnabled"),
    keyDisabled: t("dashboard.plans.keyDisabled"),
    keyStatus: t("dashboard.plans.keyStatus"),
    keyActions: t("common.actions"),
    keyExpires: t("dashboard.plans.keyExpires"),
    keyLastUsed: t("dashboard.plans.keyLastUsed"),
    keyNeverUsed: t("dashboard.plans.keyNeverUsed"),
    modelName: t("dashboard.plans.modelName"),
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

  // The range switch only changes charts that actually exist; plans with no
  // key yet have no report, so a page of only those should not carry a filter.
  const showRange = visible.some((plan) => planReports.has(plan.id));

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("dashboard.plans.title")}</SectionPageLayout.Title>
      {showRange && (
        <SectionPageLayout.Actions>
          {/* The range applies to the usage charts inside the plan cards, so it
              rides in the page header instead of in a card of its own — one
              32px control does not need a full-width bordered surface. */}
          <UsageViewTabs
            basePath="/dashboard/plans"
            params={{}}
            param="range"
            active={range.key}
            label={t("usage.range.label")}
            options={[
              { value: "today", label: t("usage.range.today") },
              { value: "7d", label: t("usage.range.7d") },
              { value: "30d", label: t("usage.range.30d") },
              { value: "all", label: t("usage.range.all") },
            ]}
          />
        </SectionPageLayout.Actions>
      )}
      <SectionPageLayout.Content>
        {visible.length === 0 ? (
          <EmptyState
            icon={<Package className="h-5 w-5" />}
            title={t("dashboard.plans.empty.title")}
          />
        ) : (
          <div className="space-y-3">
            {visible.map((plan) => {
              // One base URL per domain the plan answers on. A row without a
              // host is the catch-all: it answers on whichever domain the
              // request arrived at, so it is shown as this deployment's own
              // address rather than inventing a host for it.
              // Two real surfaces, each with a path that exists. The old example
              // (/v1/messages) was neither: it was the OpenAI base with an
              // Anthropic suffix, and a client copying it got a 404.
              const endpoints = upstreamsOf(plan).flatMap((u) => {
                const gateway = u.host ? `https://${u.host}` : base;
                return [
                  {
                    label: t("dashboard.plans.endpoint.anthropic"),
                    url: `${gateway}/anthropic`,
                    example: t("dashboard.plans.example", {
                      url: `${gateway}/anthropic/v1/messages`,
                    }),
                  },
                  {
                    label: t("dashboard.plans.endpoint.openai"),
                    url: `${gateway}/v1`,
                    example: t("dashboard.plans.example", {
                      url: `${gateway}/v1/chat/completions`,
                    }),
                  },
                ];
              });

              const local = isLocalPlan(plan);
              const planNotes = local
                ? {
                    ...notes,
                    billing: t("dashboard.plans.localBilling"),
                    client: t("dashboard.plans.localClient", { model: plan.localModel ?? "" }),
                  }
                : notes;

              return (
                <PlanCard
                  key={plan.id}
                  name={plan.name}
                  id={plan.id}
                  kindLabel={kindLabels[plan.kind] ?? plan.kind}
                  defaultOpen={visible.length === 1}
                  modelName={local ? plan.localModel : undefined}
                  quota={quotaByPlan.get(plan.id) ?? null}
                  keyCount={(planKeys.get(plan.id) ?? []).length}
                  keys={planKeys.get(plan.id) ?? []}
                  timeZone={timezoneToIana(sessionUser.timezone)}
                  usageSlot={
                    planReports.get(plan.id) ? (
                      <UsageBarChart
                        points={planReports.get(plan.id)!.series}
                        grain={range.grain}
                        metric="tokens"
                        metricLabel={t("usage.table.tokens")}
                        summary={planReports.get(plan.id)!.summary}
                        labels={{
                          credits: t("usage.table.credits"),
                          tokens: t("usage.table.tokens"),
                          requests: t("usage.table.requests"),
                          images: t("usage.table.images"),
                        }}
                        paceLabel={t("usage.chart.average", {
                          unit: t(
                            range.grain === "hour"
                              ? "usage.chart.grainHour"
                              : "usage.chart.grainDay",
                          ),
                          value: formatUsageMetric(
                            usagePace(planReports.get(plan.id)!.series, "tokens").average,
                            "tokens",
                            locale,
                          ),
                          peak: formatUsageMetric(
                            usagePace(planReports.get(plan.id)!.series, "tokens").peak,
                            "tokens",
                            locale,
                          ),
                        })}
                        emptyLabel={t("usage.empty")}
                      />
                    ) : null
                  }
                  endpoints={endpoints}
                  labels={cardLabels}
                  notes={planNotes}
                />
              );
            })}
          </div>
        )}
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
