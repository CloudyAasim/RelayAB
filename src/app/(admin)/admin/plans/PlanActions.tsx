"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { Activity, Pencil, Power, PowerOff, Trash2 } from "lucide-react";
import { PlanForm } from "./PlanForm";
import { ProbeFailureText, ProbeResult } from "./ProbeResult";
import { runProbe, type ProbeFailure, type ProbeResultData } from "./probe-client";
import { isLocalPlan, type PlanProviderOption, type PublicPlan } from "@/lib/plans/types";

/**
 * Row actions for the plan table: probe the account's quota, edit, toggle,
 * delete.
 *
 * The probe here sends only the plan id, so the route reads the *stored* key
 * — the browser never holds it after the row is saved, which is also why the
 * edit form shows a blank password box.
 */
export function PlanActions({
  plan,
  providers,
  localOnly = false,
}: {
  plan: PublicPlan;
  providers: PlanProviderOption[];
  /** The 其它 tab edits only high-concurrency translation services. */
  localOnly?: boolean;
}) {
  const t = useT();
  const [editOpen, setEditOpen] = useState(false);
  const [probeOpen, setProbeOpen] = useState(false);
  const [probe, setProbe] = useState<ProbeResultData | null>(null);
  const [probeError, setProbeError] = useState<ProbeFailure | null>(null);
  const [busy, setBusy] = useState<"probe" | "toggle" | "delete" | "">("");
  const [isPending, startTransition] = useTransition();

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

  async function toggle() {
    setBusy("toggle");
    try {
      const res = await fetch(`/api/admin/plans/${plan.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !plan.enabled }),
      });
      const data = await res.json();
      if (!data.ok) {
        alert(apiErrorMessage(t, data.error?.code, data.error?.message));
        return;
      }
      startTransition(() => window.location.reload());
    } catch {
      alert(t("common.networkError"));
    } finally {
      setBusy("");
    }
  }

  async function remove() {
    if (!confirm(t("admin.plans.confirmDelete", { name: plan.name }))) return;
    setBusy("delete");
    try {
      const res = await fetch(`/api/admin/plans/${plan.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!data.ok) {
        alert(apiErrorMessage(t, data.error?.code, data.error?.message));
        return;
      }
      startTransition(() => window.location.reload());
    } catch {
      alert(t("common.networkError"));
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      {/* Left-aligned with the header: the action column is an ordinary text
          column (see `components/ui/Table.tsx`). */}
      <div
        className={`flex flex-row items-center gap-1 ${isPending ? "opacity-60" : ""}`}
      >
        {/* A local plan has no vendor account to ask; its pool entries are
            this deployment's own providers, whose balances live elsewhere. */}
        {!isLocalPlan(plan) && (
          <Button
            size="icon"
            variant="ghost"
            onClick={probeQuota}
            loading={busy === "probe"}
            title={t("admin.plans.probe")}
            aria-label={t("admin.plans.probe")}
          >
            <Activity className="h-4 w-4" />
          </Button>
        )}
        <Button
          size="icon"
          variant="ghost"
          onClick={() => setEditOpen(true)}
          title={t("common.edit")}
        >
          <Pencil className="h-4 w-4" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          onClick={toggle}
          loading={busy === "toggle"}
          title={
            plan.enabled ? t("admin.plans.disable") : t("admin.plans.enable")
          }
          aria-label={
            plan.enabled ? t("admin.plans.disable") : t("admin.plans.enable")
          }
          className={
            plan.enabled ? "text-muted-foreground hover:text-destructive" : "text-foreground"
          }
        >
          {plan.enabled ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4" />}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          onClick={remove}
          loading={busy === "delete"}
          title={t("common.delete")}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>

      <Modal open={editOpen} onOpenChange={(o) => { if (!o) (() => setEditOpen(false))(); }}>
        <ModalContent wide>
          <ModalHeader>
            <ModalTitle>{localOnly || isLocalPlan(plan) ? t("admin.plans.editOther") : t("admin.plans.edit")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <PlanForm
              plan={plan}
              providers={providers}
              localOnly={localOnly}
              onSaved={() => {
                setEditOpen(false);
                startTransition(() => window.location.reload());
              }}
            />
          </ModalBody>
        </ModalContent>
      </Modal>

      <Modal open={probeOpen} onOpenChange={(o) => { if (!o) (() => setProbeOpen(false))(); }}>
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
}