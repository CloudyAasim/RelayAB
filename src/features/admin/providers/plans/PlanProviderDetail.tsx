"use client";

import { useRef } from "react";
import { KeyRound, Settings } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { ProviderDetailFrame } from "@/components/shared/ProviderDetailFrame";
import { ProviderEnableSwitch } from "@/components/shared/ProviderEnableSwitch";
import { useT } from "@/components/i18n/I18nProvider";
import { PlanActions, type PlanActionsHandle } from "./PlanActions";
import type { PublicPlan } from "@/lib/plans/types";

/**
 * A plan's detail: the real enable switch in the frame, edit/probe/delete
 * actions, the primary upstream address (the mirrored `baseUrl` the probe
 * actually reads — not whichever upstream happens to be first), and every
 * Host→address binding including the catch-all. The key is write-only.
 */
export function PlanProviderDetail({ plan, keyConfigured }: { plan: PublicPlan; keyConfigured: boolean }) {
  const t = useT();
  const actions = useRef<PlanActionsHandle>(null);
  const openEdit = () => actions.current?.openEdit();

  return (
    <ProviderDetailFrame
      name={plan.name}
      status={<ProviderEnableSwitch kind="plans" id={plan.id} enabled={plan.enabled} />}
      actions={<PlanActions ref={actions} plan={plan} />}
      addressLabel={t("admin.plans.baseUrl")}
      address={plan.baseUrl}
      addressAction={
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-10 w-10 shrink-0"
          title={t("common.edit")}
          aria-label={t("common.edit")}
          onClick={openEdit}
        >
          <Settings className="h-4 w-4" aria-hidden />
        </Button>
      }
      keyLabel={t("admin.providers.ws.key")}
      keyConfigured={keyConfigured}
      keyConfiguredText={t("admin.providers.ws.keyConfigured")}
      keyMissingText={t("admin.providers.ws.keyMissing")}
      keyAction={
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-10 w-10"
          title={t("admin.providers.ws.key")}
          aria-label={t("admin.providers.ws.key")}
          onClick={openEdit}
        >
          <KeyRound className="h-4 w-4" aria-hidden />
        </Button>
      }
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