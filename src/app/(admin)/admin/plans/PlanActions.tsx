"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { LegacyModal as Modal } from "@/components/ui/Modal";
import { useT } from "@/components/i18n/I18nProvider";
import { Activity, Pencil, Power, PowerOff, Trash2 } from "lucide-react";
import { PlanForm } from "./PlanForm";
import { ProbeResult, type ProbeResultData } from "./ProbeResult";
import type { PublicPlan } from "@/lib/plans/types";

/**
 * Row actions for the plan table: probe the account's quota, edit, toggle,
 * delete.
 *
 * The probe here sends only the plan id, so the route reads the *stored* key
 * — the browser never holds it after the row is saved, which is also why the
 * edit form shows a blank password box.
 */
export function PlanActions({ plan }: { plan: PublicPlan }) {
  const t = useT();
  const [editOpen, setEditOpen] = useState(false);
  const [probeOpen, setProbeOpen] = useState(false);
  const [probe, setProbe] = useState<ProbeResultData | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"probe" | "toggle" | "delete" | "">("");
  const [isPending, startTransition] = useTransition();

  async function probeQuota() {
    setProbeOpen(true);
    setBusy("probe");
    setProbe(null);
    setProbeError(null);
    try {
      const res = await fetch("/api/admin/plans/probe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: plan.id }),
      });
      const data = await res.json();
      if (!data.ok && data.error?.code) {
        setProbeError(data.error.message ?? t("admin.plans.probe.failed"));
        return;
      }
      setProbe(data as ProbeResultData);
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : t("common.failed"));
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
        alert(data.error?.message ?? t("common.failed"));
        return;
      }
      startTransition(() => window.location.reload());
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
        alert(data.error?.message ?? t("common.failed"));
        return;
      }
      startTransition(() => window.location.reload());
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      {/* `justify-end`: the cell is `text-right` and `text-align` does not
          move flex children. */}
      <div
        className={`flex flex-row items-center justify-end gap-1 ${isPending ? "opacity-60" : ""}`}
      >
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

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={t("admin.plans.edit")}
        wide
      >
        <PlanForm
          plan={plan}
          onSaved={() => {
            setEditOpen(false);
            startTransition(() => window.location.reload());
          }}
        />
      </Modal>

      <Modal
        open={probeOpen}
        onClose={() => setProbeOpen(false)}
        title={t("admin.plans.probe.title")}
        wide
      >
        {probeError && <p className="text-sm text-destructive break-words">{probeError}</p>}
        {probe ? (
          <ProbeResult result={probe} />
        ) : (
          !probeError && <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
        )}
      </Modal>
    </>
  );
}