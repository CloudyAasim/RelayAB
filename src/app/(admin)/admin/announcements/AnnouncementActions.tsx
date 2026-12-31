"use client";

/**
 * app/(admin)/admin/announcements/AnnouncementActions.tsx
 *
 * Row actions: edit, switch on/off, delete. Failures render in place under the
 * row's controls; deletion asks through a danger confirm; success soft-refreshes.
 */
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
import { AnnouncementForm, type AnnouncementRow } from "./AnnouncementForm";

export function AnnouncementActions({ announcement }: { announcement: AnnouncementRow }) {
  const t = useT();
  const router = useRouter();
  const { busy: running, error, setError, run } = useAdminMutation();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState<"toggle" | "delete" | "">("");

  async function toggle() {
    setBusy("toggle");
    await run(() => adminApi.announcements.update(announcement.id, { enabled: !announcement.enabled }));
    setBusy("");
  }

  async function confirmRemove() {
    setBusy("delete");
    const ok = await run(() => adminApi.announcements.remove(announcement.id));
    setBusy("");
    if (ok) setDeleteOpen(false);
  }

  return (
    <>
      <div className={`flex min-w-0 flex-col items-start gap-1 sm:items-end ${running ? "opacity-60" : ""}`}>
        <div className="flex flex-row items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            onClick={() => setEditOpen(true)}
            title={t("common.edit")}
            aria-label={t("common.edit")}
            disabled={running}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={() => void toggle()}
            loading={busy === "toggle"}
            disabled={running}
            title={announcement.enabled ? t("admin.announcements.disable") : t("admin.announcements.enable")}
            aria-label={announcement.enabled ? t("admin.announcements.disable") : t("admin.announcements.enable")}
            className={announcement.enabled ? "text-muted-foreground hover:text-destructive" : "text-foreground"}
          >
            {announcement.enabled ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4" />}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={() => { setError(null); setDeleteOpen(true); }}
            loading={busy === "delete"}
            disabled={running}
            title={t("common.delete")}
            aria-label={t("common.delete")}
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
        description={t("admin.announcements.confirmDelete", { title: announcement.title })}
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
            <ModalTitle>{t("admin.announcements.edit")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <AnnouncementForm
              announcement={announcement}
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
