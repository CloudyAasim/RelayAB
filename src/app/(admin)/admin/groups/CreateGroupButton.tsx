"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { useT } from "@/components/i18n/I18nProvider";
import type { ModelGroup } from "@/lib/admin/model-groups";
import { GroupForm } from "./GroupForm";

interface CreateGroupButtonProps {
  modelGroups: ModelGroup[];
  searchServices: { serviceId: string; name: string; kind: string }[];
  plans: { id: string; name: string; kind: string }[];
}

export function CreateGroupButton({
  modelGroups,
  searchServices,
  plans,
}: CreateGroupButtonProps) {
  const t = useT();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button onClick={() => setOpen(true)}>{t("admin.groups.create")}</Button>
      {open && (
        <Modal open={true} onOpenChange={(o) => { if (!o) (() => setOpen(false))(); }}>
          <ModalContent wide>
            <ModalHeader>
              <ModalTitle>{t("admin.groups.create")}</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <GroupForm
                modelGroups={modelGroups}
                searchServices={searchServices}
                plans={plans}
                onClose={() => setOpen(false)}
                onSaved={() => {
                  setOpen(false);
                  window.location.reload();
                }}
              />
            </ModalBody>
          </ModalContent>
        </Modal>
      )}
    </>
  );
}
