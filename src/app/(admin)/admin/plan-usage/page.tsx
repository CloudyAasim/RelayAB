/**
 * Admin → plan usage.
 *
 * Every plan, every account that holds a key for it, and what the vendor said
 * the calls cost. These figures come from the upstream's own `usage` field and
 * are never deducted from a relay balance — a plan is paid for upstream, so this
 * page and the credits page deliberately report different things.
 *
 * It lives beside the user-facing plan page rather than inside the usage page:
 * the usage page answers "what did this deployment bill", and folding plan calls
 * into it would make that answer larger than the money that moved.
 */
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/session";
import { listAllApiKeys } from "@/lib/db/keys";
import { listPlans } from "@/lib/db/plans";
import { listUsers } from "@/lib/db/users";
import { sumPlanUsage, type PlanUsageSummary } from "@/lib/plans/usage";
import { resolveRange } from "@/lib/usage/report";
import { timezoneOffsetMinutes } from "@/lib/timezone";
import { getT } from "@/lib/i18n/server";
import { SectionPageLayout } from "@/components/layouts";
import { Card } from "@/components/ui/Card";
import { Table, THead, TBody, TR, TH, TD, EmptyState } from "@/components/ui/Table";
import { formatUserIdentity } from "@/lib/user-identity";
import { Package } from "lucide-react";

export const dynamic = "force-dynamic";

function formatTokens(n: number): string {
  return new Intl.NumberFormat().format(n);
}

interface PlanRow {
  userId: string;
  userLabel: string;
  keyCount: number;
  today: PlanUsageSummary;
  week: PlanUsageSummary;
  all: PlanUsageSummary;
}

export default async function AdminPlanUsagePage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (me.role !== "admin") redirect("/dashboard");

  const [{ t }, plans, keys, userPage] = await Promise.all([
    getT(),
    listPlans(),
    listAllApiKeys(),
    listUsers({ limit: 200 }),
  ]);

  const tzOffsetMinutes = timezoneOffsetMinutes(me.timezone);
  const today = resolveRange({ key: "today", tzOffsetMinutes });
  const week = resolveRange({ key: "7d", tzOffsetMinutes });

  const userLabel = new Map(
    userPage.users.map((u) => [u.id, formatUserIdentity(u.username, u.displayName)]),
  );

  const sections = await Promise.all(
    plans.map(async (plan) => {
      const planKeys = keys.filter((k) => k.planId === plan.id);
      const byUser = new Map<string, string[]>();
      for (const key of planKeys) {
        const bucket = byUser.get(key.userId);
        if (bucket) bucket.push(key.id);
        else byUser.set(key.userId, [key.id]);
      }

      const rows: PlanRow[] = await Promise.all(
        [...byUser.entries()].map(async ([userId, ids]) => {
          const [day, weekSum, all] = await Promise.all([
            sumPlanUsage(ids, today),
            sumPlanUsage(ids, week),
            sumPlanUsage(ids),
          ]);
          return {
            userId,
            userLabel: userLabel.get(userId) ?? userId,
            keyCount: ids.length,
            today: day,
            week: weekSum,
            all,
          };
        }),
      );

      rows.sort((a, b) => b.all.totalTokens - a.all.totalTokens);
      const total = rows.reduce(
        (acc, row) => ({
          today: acc.today + row.today.totalTokens,
          week: acc.week + row.week.totalTokens,
          all: acc.all + row.all.totalTokens,
          requests: acc.requests + row.all.requests,
        }),
        { today: 0, week: 0, all: 0, requests: 0 },
      );

      return { plan, rows, total };
    }),
  );

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("admin.planUsage.title")}</SectionPageLayout.Title>
      <SectionPageLayout.Description>
        {t("admin.planUsage.desc")}
      </SectionPageLayout.Description>
      <SectionPageLayout.Content>
        {sections.length === 0 ? (
          <EmptyState
            icon={<Package className="h-5 w-5" />}
            title={t("admin.planUsage.empty")}
            description={t("admin.planUsage.emptyDesc")}
          />
        ) : (
          <div className="space-y-6">
            {sections.map(({ plan, rows, total }) => (
              <Card key={plan.id}>
                <div className="flex flex-wrap items-baseline gap-2 border-b border-border px-4 py-3">
                  <h2 className="font-medium">{plan.name}</h2>
                  <span className="text-xs text-muted-foreground">
                    {plan.enabled ? t("admin.planUsage.enabled") : t("admin.planUsage.disabled")}
                  </span>
                  <span className="ml-auto font-mono text-xs text-muted-foreground">
                    {t("admin.planUsage.total")}: {formatTokens(total.all)} ·{" "}
                    {t("admin.planUsage.requests")}: {formatTokens(total.requests)}
                  </span>
                </div>
                {rows.length === 0 ? (
                  <p className="px-4 pb-4 text-sm text-muted-foreground">
                    {t("admin.planUsage.noKeys")}
                  </p>
                ) : (
                  <Table bare>
                    <THead>
                      <TR>
                        <TH>{t("admin.planUsage.user")}</TH>
                        <TH>{t("admin.planUsage.keys")}</TH>
                        <TH className="text-right">{t("admin.planUsage.today")}</TH>
                        <TH className="text-right">{t("admin.planUsage.week")}</TH>
                        <TH className="text-right">{t("admin.planUsage.all")}</TH>
                        <TH className="text-right">{t("admin.planUsage.requests")}</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {rows.map((row) => (
                        <TR key={row.userId}>
                          <TD>{row.userLabel}</TD>
                          <TD className="font-mono">{row.keyCount}</TD>
                          <TD className="text-right font-mono">
                            {formatTokens(row.today.totalTokens)}
                          </TD>
                          <TD className="text-right font-mono">
                            {formatTokens(row.week.totalTokens)}
                          </TD>
                          <TD className="text-right font-mono">
                            {formatTokens(row.all.totalTokens)}
                          </TD>
                          <TD className="text-right font-mono">{formatTokens(row.all.requests)}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                )}
              </Card>
            ))}
          </div>
        )}
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
