"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Power, PowerOff, Search, Star, Trash2 } from "lucide-react";

import { useT } from "@/components/i18n/I18nProvider";
import { adminApi } from "@/features/admin/api";
import { useAdminMutation } from "@/components/admin/useAdminMutation";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { FormStatus } from "@/components/ui/FormStatus";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { SearchProviderForm, type SearchProviderRow, type SearchTemplateOption } from "./SearchProviderForm";
import { SearchProviderTestModal } from "./SearchProviderTestModal";

export function SearchProviderActions({
  provider,
  templates,
  isDefault = false,
}: {
  provider: SearchProviderRow;
  templates?: SearchTemplateOption[];
  isDefault?: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const { busy: running, error, setError, run } = useAdminMutation();
  const [editOpen, setEditOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  async function markDefault(): Promise<void> {
    await run(() => adminApi.searchSettings.update({ defaultServiceId: isDefault ? null : provider.serviceId }));
  }

  async function toggle(): Promise<void> {
    await run(() => adminApi.searchProviders.update(provider.id, { enabled: !provider.enabled }));
  }

  async function confirmRemove(): Promise<void> {
    const ok = await run(() => adminApi.searchProviders.remove(provider.id));
    if (ok) setDeleteOpen(false);
  }

  return (
    <div className={`flex flex-col gap-1 ${running ? "opacity-60" : ""}`}>
      <div className="flex items-center gap-1">
        <Button size="icon" variant="ghost" title={t("admin.searchProviders.test")} onClick={() => setTestOpen(true)} disabled={running}>
          <Search className="h-4 w-4" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          title={provider.enabled ? t("admin.searchProviders.disable") : t("admin.searchProviders.enable")}
          aria-label={provider.enabled ? t("admin.searchProviders.disable") : t("admin.searchProviders.enable")}
          onClick={() => void toggle()}
          disabled={running}
          className={provider.enabled ? "text-muted-foreground hover:text-destructive" : "text-foreground"}
        >
          {provider.enabled ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4" />}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          title={isDefault ? t("admin.searchProviders.unsetDefault") : t("admin.searchProviders.setDefault")}
          aria-label={isDefault ? t("admin.searchProviders.unsetDefault") : t("admin.searchProviders.setDefault")}
          onClick={() => void markDefault()}
          disabled={running}
          className={isDefault ? "text-primary" : "text-muted-foreground"}
        >
          <Star className="h-4 w-4" fill={isDefault ? "currentColor" : "none"} />
        </Button>
        <Button size="icon" variant="ghost" title={t("common.edit")} onClick={() => setEditOpen(true)} disabled={running}>
          <Pencil className="h-4 w-4" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          title={t("common.delete")}
          onClick={() => { setError(null); setDeleteOpen(true); }}
          disabled={running}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      <FormStatus error={error} />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(o) => { if (!running) setDeleteOpen(o); }}
        title={t("admin.confirmDelete.title")}
        description={t("admin.searchProviders.confirmDelete", { name: provider.name })}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        destructive
        busy={running}
        error={error}
        onConfirm={confirmRemove}
      />

      <Modal open={editOpen} onOpenChange={(o) => { if (!o) setEditOpen(false); }}>
        <ModalContent wide>
          <ModalHeader>
            <ModalTitle>{t("admin.searchProviders.editTitle", { name: provider.name })}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <SearchProviderForm
              provider={provider}
              templates={templates}
              onSaved={() => {
                setEditOpen(false);
                router.refresh();
              }}
            />
          </ModalBody>
        </ModalContent>
      </Modal>

      <SearchProviderTestModal
        providerId={provider.id}
        providerName={provider.name}
        open={testOpen}
        onClose={() => setTestOpen(false)}
      />
    </div>
  );
}