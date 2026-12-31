"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { FormStatus } from "@/components/ui/FormStatus";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { useT } from "@/components/i18n/I18nProvider";
import { adminApi } from "@/features/admin/api";
import { useAdminMutation } from "@/components/admin/useAdminMutation";
import { Pencil, Power, PowerOff, Trash2 } from "lucide-react";
import { MediaProviderForm, type MediaProviderRow, type MediaTemplate } from "./MediaProviderForm";

/**
 * Row actions for the media provider table. Failures render in place under the
 * row's controls; deletion asks through a danger confirm; success soft-refreshes
 * so the reader's place in the table survives.
 */
export function MediaProviderActions({
  provider,
  templates,
}: {
  provider: MediaProviderRow;
  templates: MediaTemplate[];
}) {
  const t = useT();
  const router = useRouter();
  const { busy: running, error, setError, run } = useAdminMutation();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState<"toggle" | "delete" | "">("");

  async function toggle() {
    setBusy("toggle");
    await run(() => adminApi.mediaProviders.update(provider.id, { enabled: !provider.enabled }));
    setBusy("");
  }

  async function confirmRemove() {
    setBusy("delete");
    const ok = await run(() => adminApi.mediaProviders.remove(provider.id));
    setBusy("");
    if (ok) setDeleteOpen(false);
  }

  return (
    <>
      <div className={`flex flex-col gap-1 ${running ? "opacity-60" : ""}`}>
        <div className="flex flex-row items-center gap-1">
          <Button size="icon" variant="ghost" onClick={() => setEditOpen(true)} title={t("common.edit")} disabled={running}>
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={() => void toggle()}
            loading={busy === "toggle"}
            disabled={running}
            title={provider.enabled ? t("admin.mediaProviders.disable") : t("admin.mediaProviders.enable")}
            aria-label={provider.enabled ? t("admin.mediaProviders.disable") : t("admin.mediaProviders.enable")}
            className={provider.enabled ? "text-muted-foreground hover:text-destructive" : "text-foreground"}
          >
            {provider.enabled ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4" />}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={() => { setError(null); setDeleteOpen(true); }}
            loading={busy === "delete"}
            disabled={running}
            title={t("common.delete")}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
        <FormStatus error={error} />
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(o) => { if (!running) setDeleteOpen(o); }}
        title={t("admin.confirmDelete.title")}
        description={t("admin.mediaProviders.confirmDelete", { name: provider.name })}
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
            <ModalTitle>{t("admin.mediaProviders.edit")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <MediaProviderForm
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
    </>
  );
}