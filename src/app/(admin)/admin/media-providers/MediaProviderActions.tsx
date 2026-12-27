"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { Pencil, Power, PowerOff, Trash2 } from "lucide-react";
import { MediaProviderForm, type MediaProviderRow, type MediaTemplate } from "./MediaProviderForm";

/**
 * Row actions for the media provider table — the media counterpart of
 * `ProviderActions`: the table row stays collapsed, and the full editor only
 * opens when you hit the pencil.
 */
export function MediaProviderActions({
  provider,
  templates,
}: {
  provider: MediaProviderRow;
  templates: MediaTemplate[];
}) {
  const t = useT();
  const [editOpen, setEditOpen] = useState(false);
  const [busy, setBusy] = useState<"toggle" | "delete" | "">("");
  const [isPending, startTransition] = useTransition();

  async function toggle() {
    setBusy("toggle");
    try {
      const res = await fetch(`/api/admin/media-providers/${provider.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !provider.enabled }),
      });
      const data = await res.json();
      if (!data.ok) {
        alert(apiErrorMessage(t, data.error?.code, data.error?.message ?? t("common.failed")));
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
    if (!confirm(t("admin.mediaProviders.confirmDelete", { name: provider.name }))) return;
    setBusy("delete");
    try {
      const res = await fetch(`/api/admin/media-providers/${provider.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!data.ok) {
        alert(apiErrorMessage(t, data.error?.code, data.error?.message ?? t("common.failed")));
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
          column (see `components/ui/Table.tsx`), so the buttons start at the
          same edge as 「操作」 above them. */}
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
        {/*
          Two different icons for one button: the icon shows the **action**, and
          the title spells it out. One icon for two opposite actions is a
          button nobody can read.
        */}
        <Button
          size="icon"
          variant="ghost"
          onClick={toggle}
          loading={busy === "toggle"}
          title={
            provider.enabled
              ? t("admin.mediaProviders.disable")
              : t("admin.mediaProviders.enable")
          }
          aria-label={
            provider.enabled
              ? t("admin.mediaProviders.disable")
              : t("admin.mediaProviders.enable")
          }
          className={
            provider.enabled ? "text-muted-foreground hover:text-destructive" : "text-foreground"
          }
        >
          {provider.enabled ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4" />}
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
            <ModalTitle>{t("admin.mediaProviders.edit")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <MediaProviderForm
              provider={provider}
              templates={templates}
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
