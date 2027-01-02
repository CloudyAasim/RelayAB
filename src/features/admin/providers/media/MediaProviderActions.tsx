"use client";

import { forwardRef, useImperativeHandle, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { FormStatus } from "@/components/ui/FormStatus";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { useT } from "@/components/i18n/I18nProvider";
import { adminApi } from "@/features/admin/api";
import { useAdminMutation } from "@/components/admin/useAdminMutation";
import { Pencil, Trash2 } from "lucide-react";
import { MediaProviderForm, type MediaProviderRow, type MediaTemplate } from "./MediaProviderForm";

/** Detail actions for one media provider. The enable switch lives in the shared frame. */
export interface MediaProviderActionsHandle {
  openEdit: () => void;
}

interface Props {
  provider: MediaProviderRow;
  templates: MediaTemplate[];
}

export const MediaProviderActions = forwardRef<MediaProviderActionsHandle, Props>(function MediaProviderActions(
  { provider, templates },
  ref,
) {
  const t = useT();
  const router = useRouter();
  const { busy: running, error, setError, run } = useAdminMutation();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  useImperativeHandle(ref, () => ({
    openEdit: () => {
      setError(null);
      setEditOpen(true);
    },
  }));

  async function confirmRemove() {
    const ok = await run(() => adminApi.mediaProviders.remove(provider.id));
    if (ok) setDeleteOpen(false);
  }

  return (
    <>
      <div className={`flex flex-col gap-1 ${running ? "opacity-60" : ""}`}>
        <div className="flex flex-row items-center gap-1">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={() => {
              setError(null);
              setEditOpen(true);
            }}
            title={t("common.edit")}
            aria-label={t("common.edit")}
            disabled={running}
          >
            <Pencil className="h-4 w-4" aria-hidden />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={() => { setError(null); setDeleteOpen(true); }}
            disabled={running}
            title={t("common.delete")}
            aria-label={t("common.delete")}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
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
});
