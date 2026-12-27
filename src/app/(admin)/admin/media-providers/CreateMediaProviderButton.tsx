"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { useT } from "@/components/i18n/I18nProvider";
import { MediaProviderForm, type MediaTemplate } from "./MediaProviderForm";

/** "添加服务商" — opens the same editor used by the row actions. */
export function CreateMediaProviderButton({ templates }: { templates: MediaTemplate[] }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        {t("admin.mediaProviders.new")}
      </Button>
      <Modal open={open} onOpenChange={(o) => { if (!o) (() => setOpen(false))(); }}>
        <ModalContent wide>
          <ModalHeader>
            <ModalTitle>{t("admin.mediaProviders.new")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <MediaProviderForm
              templates={templates}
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
