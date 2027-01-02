"use client";

/**
 * The text provider's read-only preview: the real enable switch and the unified
 * test/edit/delete actions on top, then the address, key status, served
 * interfaces and the model mapping as facts. Editing, additive sync and model
 * removal all live in the top edit flow, never as scattered body controls.
 */
import { type ReactNode } from "react";
import { ProviderDetailFrame } from "@/components/shared/ProviderDetailFrame";
import { ProviderEnableSwitch } from "@/components/shared/ProviderEnableSwitch";
import { ProviderModelList } from "@/components/shared/ProviderModelList";
import { ProviderActions } from "@/app/(admin)/admin/providers/ProviderActions";
import { useT } from "@/components/i18n/I18nProvider";
import { Badge } from "@/components/ui/Badge";

export function ProviderTextDetail({
  id,
  name,
  enabled,
  baseUrl,
  keyConfigured,
  mapping,
  interfaces,
}: {
  id: string;
  name: string;
  enabled: boolean;
  baseUrl: string | null;
  keyConfigured: boolean;
  mapping: Record<string, string>;
  interfaces: ReactNode;
}) {
  const t = useT();

  return (
    <ProviderDetailFrame
      name={name}
      status={<ProviderEnableSwitch id={id} enabled={enabled} />}
      actions={<ProviderActions providerId={id} providerName={name} />}
      addressLabel={t("admin.providers.create.baseUrl")}
      address={baseUrl}
      keyLabel={t("admin.providers.ws.key")}
      keyConfigured={keyConfigured}
      keyConfiguredText={t("admin.providers.ws.keyConfigured")}
      keyMissingText={t("admin.providers.ws.keyMissing")}
    >
      <div className="space-y-3">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">{t("admin.providers.table.interfaces")}</p>
          {interfaces}
        </div>
        <ProviderModelList
          readOnly
          status={
            <Badge tone={enabled ? "success" : "neutral"}>
              {enabled ? t("dashboard.status.enabled") : t("dashboard.status.disabled")}
            </Badge>
          }
          mapping={mapping}
        />
      </div>
    </ProviderDetailFrame>
  );
}