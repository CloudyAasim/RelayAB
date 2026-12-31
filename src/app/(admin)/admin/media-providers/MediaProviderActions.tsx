"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";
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

  /**
   * One sentence for a failure that has no field of its own to sit under (the
   * row actions have no form to hang one on).
   *
   * Every internal route answers the shared envelope and `apiFetch` has
   * already turned `{ ok: false, error }` into an `ApiClientError`, so the
   * code is localized here and any field sentences ride along instead of being
   * dropped.
   */
  function describeFailure(err: unknown): string {
    if (!(err instanceof ApiClientError)) return t("common.networkError");
    const base = apiErrorMessage(t, err.code, err.message);
    const fields = Object.entries(err.fieldErrors ?? {}).flatMap(([field, messages]) =>
      messages.map((message) => `${field}: ${message}`),
    );
    return fields.length > 0 ? `${base} (${fields.join("; ")})` : base;
  }

  async function toggle() {
    setBusy("toggle");
    try {
      // No credential is sent here: a toggle changes `enabled` and nothing else.
      await adminApi.mediaProviders.update(provider.id, { enabled: !provider.enabled });
      startTransition(() => window.location.reload());
    } catch (err) {
      alert(describeFailure(err));
    } finally {
      setBusy("");
    }
  }

  async function remove() {
    if (!confirm(t("admin.mediaProviders.confirmDelete", { name: provider.name }))) return;
    setBusy("delete");
    try {
      await adminApi.mediaProviders.remove(provider.id);
      startTransition(() => window.location.reload());
    } catch (err) {
      alert(describeFailure(err));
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
