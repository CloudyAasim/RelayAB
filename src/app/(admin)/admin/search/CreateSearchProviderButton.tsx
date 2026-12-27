"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { useT } from "@/components/i18n/I18nProvider";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { SearchProviderForm, type SearchTemplateOption } from "./SearchProviderForm";

export function CreateSearchProviderButton({ templates }: { templates?: SearchTemplateOption[] }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        {t("admin.searchProviders.new")}
      </Button>
      <Modal open={open} onOpenChange={(o) => { if (!o) (() => setOpen(false))(); }}>
        <ModalContent wide>
          <ModalHeader>
            <ModalTitle>{t("admin.searchProviders.new")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <SearchProviderForm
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
