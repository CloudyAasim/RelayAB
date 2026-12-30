"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { Pencil, Power, PowerOff, Trash2 } from "lucide-react";
import { OtherProviderForm } from "./OtherProviderForm";
import type { PlanProviderOption, PublicPlan } from "@/lib/plans/types";

/** Row actions for one 其它服务商: edit, toggle, delete. */
export function OtherProviderActions({
  plan,
  providers,
}: {
  plan: PublicPlan;
  providers: PlanProviderOption[];
}) {
  const t = useT();
  const [editOpen, setEditOpen] = useState(false);
  const [busy, setBusy] = useState<"toggle" | "delete" | "">("");
  const [isPending, startTransition] = useTransition();

  async function toggle() {
    setBusy("toggle");
    try {
      const res = await fetch(`/api/admin/other-providers/${plan.id}`, {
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
      const res = await fetch(`/api/admin/other-providers/${plan.id}`, { method: "DELETE" });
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
      <div
        className={`flex flex-row items-center gap-1 ${isPending ? "opacity-60" : ""}`}
      >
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
            <ModalTitle>{t("admin.plans.editOther")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <OtherProviderForm
              plan={plan}
              providers={providers}
              onSaved={() => {
                setEditOpen(false);
                startTransition(() => window.location.reload());
              }}
            />
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
}
