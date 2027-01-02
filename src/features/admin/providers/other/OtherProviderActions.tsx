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
import { OtherProviderForm } from "./OtherProviderForm";
import type { PlanProviderOption, PublicPlan } from "@/lib/plans/types";

export interface OtherProviderActionsHandle {
  /** Opens the existing local-model and pool editor. */
  openEdit: () => void;
}

interface Props {
  plan: PublicPlan;
  providers: PlanProviderOption[];
}

/**
 * Row actions for one other provider: edit and delete with in-place failure.
 * Enable/disable owns the detail frame's real switch, so there is no second
 * toggle button here.
 */
export const OtherProviderActions = forwardRef<OtherProviderActionsHandle, Props>(function OtherProviderActions(
  { plan, providers },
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
    const ok = await run(() => adminApi.otherProviders.remove(plan.id));
    if (ok) setDeleteOpen(false);
  }

  return (
    <>
      <div className={`flex flex-col gap-1 ${running ? "opacity-60" : ""}`}>
        <div className="flex flex-row items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            className="h-11 w-11"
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
            size="icon"
            variant="ghost"
            className="h-11 w-11"
            onClick={() => {
              setError(null);
              setDeleteOpen(true);
            }}
            loading={running}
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
        description={t("admin.plans.confirmDelete", { name: plan.name })}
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
            <ModalTitle>{t("admin.plans.editOther")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <OtherProviderForm
              plan={plan}
              providers={providers}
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
