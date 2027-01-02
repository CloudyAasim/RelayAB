"use client";

import type { ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";
import { ProviderDetailFrame } from "@/components/shared/ProviderDetailFrame";
import { ProviderEnableSwitch } from "@/components/shared/ProviderEnableSwitch";
import { ProviderModelList } from "@/components/shared/ProviderModelList";
import { useT } from "@/components/i18n/I18nProvider";
import { isPassthroughMode, servedCapabilities, type PublicMediaProvider } from "@/lib/media/spec";
import { MediaProviderActions } from "./MediaProviderActions";
import type { MediaTemplate } from "./MediaProviderForm";

export function MediaProviderDetail({
  provider,
  templates,
  keyConfigured,
}: {
  provider: PublicMediaProvider;
  templates: MediaTemplate[];
  keyConfigured: boolean;
}) {
  const t = useT();
  const mapping: Record<string, string> = {};
  const meta: Record<string, ReactNode> = {};
  for (const [clientId, model] of Object.entries(provider.models)) {
    mapping[clientId] = model.upstreamId;
    meta[clientId] = (
      <span className="inline-flex flex-wrap items-center gap-1">
        <Badge tone="neutral">
          {t("admin.mediaProviders.models.price")}{" "}
          <span className="font-mono tabular-nums">{model.pricePerItem}</span>
        </Badge>
        <Badge tone={model.enabled ? "success" : "neutral"}>
          {model.enabled ? t("dashboard.status.enabled") : t("dashboard.status.disabled")}
        </Badge>
      </span>
    );
  }

  return (
    <ProviderDetailFrame
      name={provider.name}
      status={<ProviderEnableSwitch kind="media" id={provider.id} enabled={provider.enabled} />}
      actions={<MediaProviderActions provider={provider} templates={templates} />}
      addressLabel={t("admin.mediaProviders.baseUrl")}
      address={provider.baseUrl}
      keyLabel={t("admin.providers.ws.key")}
      keyConfigured={keyConfigured}
      keyConfiguredText={t("admin.providers.ws.keyConfigured")}
      keyMissingText={t("admin.providers.ws.keyMissing")}
    >
      <div className="space-y-3">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            {t("admin.mediaProviders.capabilities")}
          </p>
          <div className="flex flex-wrap gap-1">
            {isPassthroughMode(provider.mode) ? (
              <Badge tone="neutral">{t("admin.mediaProviders.mode.passthrough")}</Badge>
            ) : (
              servedCapabilities(provider.specs).map((served) => (
                <Badge key={served.capability} tone="primary">
                  {served.capability}
                </Badge>
              ))
            )}
          </div>
        </div>
        <ProviderModelList mapping={mapping} meta={meta} readOnly />
      </div>
    </ProviderDetailFrame>
  );
}
