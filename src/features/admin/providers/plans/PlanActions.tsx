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
import { Activity, Pencil, Trash2 } from "lucide-react";
import { PlanForm } from "./PlanForm";
import { ProbeFailureText, ProbeResult } from "./ProbeResult";
import { runProbe, type ProbeFailure, type ProbeResultData } from "./probe-client";
import type { PublicPlan } from "@/lib/plans/types";

export interface PlanActionsHandle {
  /** Opens the existing edit flow. */
  openEdit: () => void;
  /** Probes the primary upstream's quota (the address the probe actually uses). */
  runProbe: () => void;
}

/**
 * Row actions for a plan: probe the primary upstream's quota, edit, delete.
 * Enable/disable lives in the detail frame's real switch, not a duplicate
 * toggle here. Failures render in place; delete asks through a danger confirm;
 * success soft-refreshes.
 */
export const PlanActions = forwardRef<PlanActionsHandle, { plan: PublicPlan }>(function PlanActions(
  { plan },
  ref,
) {
  const t = useT();
  const router = useRouter();
  const { busy: running, error, setError, run } = useAdminMutation();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [probeOpen, setProbeOpen] = useState(false);
  const [probe, setProbe] = useState<ProbeResultData | null>(null);
  const [probeError, setProbeError] = useState<ProbeFailure | null>(null);
  const [busy, setBusy] = useState<"probe" | "delete" | "">("");

  useImperativeHandle(ref, () => ({
    openEdit: () => setEditOpen(true),
    runProbe: () => void probeQuota(),
  }));

  async function probeQuota() {
    setProbeOpen(true);
    setBusy("probe");
    setProbe(null);
    setProbeError(null);
    try {
      const outcome = await runProbe({ id: plan.id });
      if (outcome.kind === "failure") {
        setProbeError(outcome.failure);
        return;
      }
      setProbe(outcome.result);
    } finally {
      setBusy("");
    }
  }

  async function confirmRemove() {
    setBusy("delete");
    const ok = await run(() => adminApi.plans.remove(plan.id));
    setBusy("");
    if (ok) setDeleteOpen(false);
  }

  return (
    <>
      <div className={`flex flex-col gap-1 ${running ? "opacity-60" : ""}`}>
        <div className="flex flex-row items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            onClick={() => void probeQuota()}
            loading={busy === "probe"}
            disabled={running}
            title={t("admin.plans.probe")}
            aria-label={t("admin.plans.probe")}
          >
            <Activity className="h-4 w-4" />
          </Button>
          <Button size="icon" variant="ghost" onClick={() => setEditOpen(true)} title={t("common.edit")} disabled={running} aria-label={t("common.edit")}>
            <Pencil className="h-4 w-4" />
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
            <ModalTitle>{t("admin.plans.edit")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <PlanForm
              plan={plan}
              onSaved={() => {
                setEditOpen(false);
                router.refresh();
              }}
            />
          </ModalBody>
        </ModalContent>
      </Modal>

      <Modal open={probeOpen} onOpenChange={(o) => { if (!o) setProbeOpen(false); }}>
        <ModalContent wide>
          <ModalHeader>
            <ModalTitle>{t("admin.plans.probe.title")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            {probeError && <ProbeFailureText failure={probeError} />}
            {probe ? (
              <ProbeResult result={probe} />
            ) : (
              !probeError && <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
            )}
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
});