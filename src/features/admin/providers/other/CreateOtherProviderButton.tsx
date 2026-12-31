"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { useT } from "@/components/i18n/I18nProvider";
import { OtherProviderForm } from "./OtherProviderForm";
import type { PlanProviderOption } from "@/lib/plans/types";

/** "添加服务商" on the 其它 tab — creates one 其它服务商 record. */
export function CreateOtherProviderButton({
  providers,
}: {
  providers: PlanProviderOption[];
}) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button onClick={() => setOpen(true)}>{t("admin.plans.new")}</Button>
      <Modal open={open} onOpenChange={(o) => { if (!o) (() => setOpen(false))(); }}>
        <ModalContent wide>
          <ModalHeader>
            <ModalTitle>{t("admin.plans.new.otherTitle")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <OtherProviderForm
              providers={providers}
              onSaved={() => {
                setOpen(false);
                router.refresh();
              }}
            />
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
}
