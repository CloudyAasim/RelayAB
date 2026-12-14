"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { LegacyModal as Modal } from "@/components/ui/Modal";
import { useT } from "@/components/i18n/I18nProvider";
import { PlanForm } from "./PlanForm";

/**
 * "添加服务商" — opens the same editor used by the row actions.
 *
 * The label matches the other three provider pages ("add service provider"),
 * while the dialog keeps its own title so it still says what it creates: a plan.
 */
export function CreatePlanButton() {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button onClick={() => setOpen(true)}>{t("admin.plans.new")}</Button>
      {/* The button says 「添加服务商」 like the other three provider pages, but
          the dialog itself still has to say what it creates. */}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("admin.plans.new.title")}
        wide
      >
        <PlanForm
          onSaved={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      </Modal>
    </>
  );
}