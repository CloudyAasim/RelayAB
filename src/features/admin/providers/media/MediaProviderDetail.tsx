"use client";

import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Settings } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { ProviderDetailFrame } from "@/components/shared/ProviderDetailFrame";
import { ProviderEnableSwitch } from "@/components/shared/ProviderEnableSwitch";
import { ProviderModelList } from "@/components/shared/ProviderModelList";
import { useT } from "@/components/i18n/I18nProvider";
import { ApiClientError } from "@/lib/client/api";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { isPassthroughMode, servedCapabilities, type PublicMediaProvider } from "@/lib/media/spec";
import { adminApi } from "@/features/admin/api";
import {
  MediaProviderActions,
  type MediaProviderActionsHandle,
} from "./MediaProviderActions";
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
  const router = useRouter();
  const actions = useRef<MediaProviderActionsHandle>(null);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const openEdit = () => actions.current?.openEdit();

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

  function editAction(label: string) {
    const text = `${t("common.edit")} ${label}`;
    return (
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="shrink-0"
        title={text}
        aria-label={text}
        onClick={openEdit}
      >
        <Settings className="h-4 w-4" aria-hidden />
      </Button>
    );
  }

  async function confirmRemove() {
    if (!removeTarget || busy) return;
    setBusy(true);
    setError(null);
    try {
      // Keep every untouched model config intact; never write the display mapping back.
      const next = { ...provider.models };
      delete next[removeTarget];
      await adminApi.mediaProviders.update(provider.id, { models: next });
      setRemoveTarget(null);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? apiErrorMessage(t, err.code, err.message)
          : t("common.networkError"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ProviderDetailFrame
        name={provider.name}
        status={<ProviderEnableSwitch kind="media" id={provider.id} enabled={provider.enabled} />}
        actions={<MediaProviderActions ref={actions} provider={provider} templates={templates} />}
        addressLabel={t("admin.mediaProviders.baseUrl")}
        address={provider.baseUrl}
        addressAction={editAction(t("admin.mediaProviders.baseUrl"))}
        keyLabel={t("admin.providers.ws.key")}
        keyConfigured={keyConfigured}
        keyConfiguredText={t("admin.providers.ws.keyConfigured")}
        keyMissingText={t("admin.providers.ws.keyMissing")}
        keyAction={editAction(t("admin.providers.ws.key"))}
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
          <ProviderModelList
            mapping={mapping}
            meta={meta}
            onEdit={openEdit}
            onRemove={(clientId) => {
              setError(null);
              setRemoveTarget(clientId);
            }}
          />
        </div>
      </ProviderDetailFrame>
      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setRemoveTarget(null);
        }}
        title={t("admin.confirmDelete.title")}
        description={removeTarget ?? undefined}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        destructive
        busy={busy}
        error={error}
        onConfirm={confirmRemove}
      />
    </>
  );
}
