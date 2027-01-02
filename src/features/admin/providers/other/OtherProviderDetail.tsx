"use client";

import { useRef } from "react";
import { Pencil } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ProviderDetailFrame } from "@/components/shared/ProviderDetailFrame";
import { ProviderEnableSwitch } from "@/components/shared/ProviderEnableSwitch";
import { useT } from "@/components/i18n/I18nProvider";
import { localPlanTypeOf, type PlanProviderOption, type PublicPlan } from "@/lib/plans/types";
import { OtherProviderActions, type OtherProviderActionsHandle } from "./OtherProviderActions";

/**
 * A local pool's detail: the real enable switch, edit/delete actions, the local
 * model name, and every weighted provider/model entry in the pool. A local plan
 * holds no credential and has no single upstream address, so the frame's key
 * row stays hidden and the summary row names the local service type instead.
 */
export function OtherProviderDetail({
  plan,
  providers,
}: {
  plan: PublicPlan;
  providers: PlanProviderOption[];
}) {
  const t = useT();
  const actions = useRef<OtherProviderActionsHandle>(null);
  const openEdit = () => actions.current?.openEdit();

  const pool = plan.pool ?? [];
  const localModel = plan.localModel?.trim() ?? "";
  const localType = localPlanTypeOf(plan.localType);
  const providerById = new Map(providers.map((provider) => [provider.id, provider]));

  return (
    <ProviderDetailFrame
      name={plan.name}
      status={<ProviderEnableSwitch kind="other" id={plan.id} enabled={plan.enabled} />}
      actions={<OtherProviderActions ref={actions} plan={plan} providers={providers} />}
      addressLabel={t("admin.plans.pool")}
      address={t("admin.plans.pool.hint")}
      addressAction={
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-11 w-11 shrink-0"
          title={t("common.edit")}
          aria-label={t("common.edit")}
          onClick={openEdit}
        >
          <Pencil className="h-4 w-4" aria-hidden />
        </Button>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-md border border-border bg-muted/20 px-3 py-3">
            <p className="text-xs font-medium text-muted-foreground">{t("admin.plans.localModel")}</p>
            <code className="mt-1 block break-all font-mono text-sm text-foreground">
              {localModel || "—"}
            </code>
          </div>
          <div className="rounded-md border border-border bg-muted/20 px-3 py-3">
            <p className="text-xs font-medium text-muted-foreground">{t("admin.plans.localType")}</p>
            <Badge tone="neutral">{t(`admin.plans.localType.${localType}`)}</Badge>
          </div>
        </div>

        <section className="rounded-md border border-border" aria-label={t("admin.plans.pool")}>
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-3 py-3">
            <div className="min-w-0 space-y-1">
              <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                {t("admin.plans.pool")}
                <Badge tone="neutral">{pool.length}</Badge>
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 shrink-0"
              title={t("common.edit")}
              aria-label={t("common.edit")}
              onClick={openEdit}
            >
              <Pencil className="mr-1.5 h-4 w-4" aria-hidden />
              {t("common.edit")}
            </Button>
          </div>

          {pool.length === 0 ? (
            <p className="px-3 py-4 text-xs text-muted-foreground">{t("admin.plans.pool.required")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {pool.map((entry) => {
                const provider = providerById.get(entry.providerId);
                const providerLabel = provider
                  ? provider.enabled
                    ? provider.name
                    : t("admin.plans.pool.providerDisabled", { name: provider.name })
                  : t("admin.plans.pool.providerMissing", { id: entry.providerId });
                const modelMissing = Boolean(provider && !provider.models.includes(entry.model));
                const modelLabel = modelMissing
                  ? t("admin.plans.pool.modelMissing", { model: entry.model })
                  : entry.model;

                return (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-center gap-3 px-3 py-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="min-w-0 break-all font-mono text-sm font-medium text-foreground">
                        {providerLabel}
                      </p>
                      <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        <span>{t("admin.plans.pool.model")}</span>
                        <span
                          className={
                            modelMissing
                              ? "break-all text-destructive"
                              : "break-all font-mono text-foreground"
                          }
                        >
                          {modelLabel}
                        </span>
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="text-xs text-muted-foreground">{t("admin.plans.pool.weight")}</span>
                      <Badge tone={entry.weight === 0 ? "warning" : "neutral"}>{entry.weight}</Badge>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </ProviderDetailFrame>
  );
}
