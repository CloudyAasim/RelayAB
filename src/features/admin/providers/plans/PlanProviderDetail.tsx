"use client";

import { Badge } from "@/components/ui/Badge";
import { ProviderDetailFrame } from "@/components/shared/ProviderDetailFrame";
import { ProviderEnableSwitch } from "@/components/shared/ProviderEnableSwitch";
import { useT } from "@/components/i18n/I18nProvider";
import { PlanActions } from "./PlanActions";
import type { PublicPlan } from "@/lib/plans/types";

/**
 * A plan's read-only preview: the real enable switch and unified edit/probe/
 * delete actions sit on top, followed by the primary upstream address, every
 * Host→address binding, and the plan kind. The key is write-only.
 */
export function PlanProviderDetail({ plan, keyConfigured }: { plan: PublicPlan; keyConfigured: boolean }) {
  const t = useT();

  return (
    <ProviderDetailFrame
      name={plan.name}
      status={<ProviderEnableSwitch kind="plans" id={plan.id} enabled={plan.enabled} />}
      actions={<PlanActions plan={plan} />}
      addressLabel={t("admin.plans.baseUrl")}
      address={plan.baseUrl}
      keyLabel={t("admin.providers.ws.key")}
      keyConfigured={keyConfigured}
      keyConfiguredText={t("admin.providers.ws.keyConfigured")}
      keyMissingText={t("admin.providers.ws.keyMissing")}
    >
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">{t("admin.plans.kind")}</p>
        <Badge tone="neutral">{t(`admin.plans.kind.${plan.kind}`)}</Badge>
        <p className="text-xs font-medium text-muted-foreground">{t("admin.plans.endpoint")}</p>
        <ul className="space-y-1">
          {plan.upstreams.map((u) => (
            <li
              key={u.id}
              className="flex min-w-0 flex-wrap items-center gap-2 rounded-md bg-muted/40 px-2 py-1.5 text-xs"
            >
              <span className="shrink-0 font-mono text-foreground">
                {u.host || t("admin.plans.upstream.catchAll")}
              </span>
              <span className="text-muted-foreground" aria-hidden>→</span>
              <code className="min-w-0 break-all font-mono text-muted-foreground">{u.baseUrl}</code>
            </li>
          ))}
        </ul>
      </div>
    </ProviderDetailFrame>
  );
}
