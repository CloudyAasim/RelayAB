"use client";

/**
 * The text provider's detail: a real enable/disable switch top-right, the
 * existing test/edit/delete actions beside it, the address and key-status as
 * light input-style rows with REAL trailing controls (edit / test), and the
 * real model mapping with collapse + search + per-row edit / confirmed remove.
 * Sync and add open the existing edit flow (additive merge, user saves) —
 * never a direct overwrite from here. The key itself is never recoverable.
 */
import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Settings } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { ProviderDetailFrame } from "@/components/shared/ProviderDetailFrame";
import { ProviderEnableSwitch } from "@/components/shared/ProviderEnableSwitch";
import { ProviderModelList } from "@/components/shared/ProviderModelList";
import {
  ProviderActions,
  type ProviderActionsHandle,
} from "@/app/(admin)/admin/providers/ProviderActions";
import { useT } from "@/components/i18n/I18nProvider";
import { Badge } from "@/components/ui/Badge";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";

export function ProviderTextDetail({
  id,
  name,
  enabled,
  baseUrl,
  keyConfigured,
  mapping,
  modelConfigs,
  interfaces,
}: {
  id: string;
  name: string;
  enabled: boolean;
  baseUrl: string | null;
  keyConfigured: boolean;
  mapping: Record<string, string>;
  modelConfigs: Record<string, unknown>;
  interfaces: ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const actions = useRef<ProviderActionsHandle>(null);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const openEdit = () => actions.current?.openEdit();

  async function confirmRemove() {
    if (!removeTarget || busy) return;
    setBusy(true);
    setError(null);
    try {
      // Same semantics as the edit form: drop the removed model's config too,
      // keep every other config untouched.
      const next = { ...mapping };
      delete next[removeTarget];
      const nextConfigs = { ...modelConfigs };
      delete nextConfigs[removeTarget];
      await adminApi.providers.update(id, { modelMapping: next, modelConfigs: nextConfigs });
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
        name={name}
        status={<ProviderEnableSwitch id={id} enabled={enabled} />}
        actions={<ProviderActions ref={actions} providerId={id} providerName={name} />}
        addressLabel={t("admin.providers.create.baseUrl")}
        address={baseUrl}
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
          <span className="flex shrink-0 items-center gap-1">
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
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => actions.current?.runTest()}
            >
              {t("admin.providers.test")}
            </Button>
          </span>
        }
      >
        <div className="space-y-3">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{t("admin.providers.table.interfaces")}</p>
            {interfaces}
          </div>
          <ProviderModelList
            status={
              <Badge tone={enabled ? "success" : "neutral"}>
                {enabled ? t("dashboard.status.enabled") : t("dashboard.status.disabled")}
              </Badge>
            }
            mapping={mapping}
            onSync={() => actions.current?.openSync()}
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
        onOpenChange={(o) => {
          if (!o && !busy) setRemoveTarget(null);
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