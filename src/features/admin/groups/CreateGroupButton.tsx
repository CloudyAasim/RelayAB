"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { DrawerForm } from "@/components/shared/DrawerForm";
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
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button onClick={() => setOpen(true)}>{t("admin.groups.create")}</Button>
      <DrawerForm open={open} onOpenChange={setOpen} title={t("admin.groups.create")} wide>
        <GroupForm
          modelGroups={modelGroups}
          searchServices={searchServices}
          plans={plans}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      </DrawerForm>
    </>
  );
}
