"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { LegacyModal as Modal } from "@/components/ui/Modal";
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
        <Modal open onClose={() => setOpen(false)} wide title={t("admin.groups.create")}>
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
        </Modal>
      )}
    </>
  );
}
