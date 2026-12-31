"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { FormStatus } from "@/components/ui/FormStatus";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";
import { useAdminMutation } from "@/components/admin/useAdminMutation";
import type { ApiKey } from "@/lib/db/types";
import { assistantKeyLabel } from "@/lib/assistant-key-label";
import { MoreHorizontal, Power, Trash2, Ban, Pencil } from "lucide-react";

function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const tz = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - tz).toISOString().slice(0, 16);
}

export function KeyActions({ apiKey }: { apiKey: ApiKey }) {
  const t = useT();
  const router = useRouter();
  const { busy, error, setError, run } = useAdminMutation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // Edit state: label, expiry and per-key model narrowing.
  const [renameModal, setRenameModal] = useState(false);
  const [renameValue, setRenameValue] = useState(apiKey.label);
  const [editExpiresAt, setEditExpiresAt] = useState(toLocalInput(apiKey.expiresAt));
  const [editModels, setEditModels] = useState(apiKey.allowedModels.join(", "));
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renameFieldErrors, setRenameFieldErrors] = useState<Record<string, string[]> | null>(null);
  const [renameLoading, setRenameLoading] = useState(false);

  const displayLabel = assistantKeyLabel(apiKey.label, t);

  function renameFieldError(field: string): string | undefined {
    return renameFieldErrors?.[field]?.[0];
  }

  const otherRenameFieldErrors = Object.entries(renameFieldErrors ?? {}).filter(
    ([field]) => !["label", "expiresAt", "allowedModels"].includes(field),
  );

  function openMenu() {
    setError(null);
    setMenuOpen(true);
  }

  /** Row mutations stay in the menu: on failure the sentence renders in place. */
  async function toggle(enabled: boolean) {
    const ok = await run(() => adminApi.keys.toggle(apiKey.id, { enabled }));
    if (ok) setMenuOpen(false);
  }

  async function forceDisable() {
    const ok = await run(() => adminApi.keys.toggle(apiKey.id, { enabled: false, forceDisabled: true }));
    if (ok) setMenuOpen(false);
  }

  async function clearForceDisable() {
    const ok = await run(() => adminApi.keys.toggle(apiKey.id, { forceDisabled: false }));
    if (ok) setMenuOpen(false);
  }

  async function confirmRemove() {
    const ok = await run(() => adminApi.keys.remove(apiKey.id));
    if (ok) {
      setDeleteOpen(false);
      setMenuOpen(false);
    }
  }

  const effectiveStatus = apiKey.forceDisabled === true
    ? "force_disabled"
    : apiKey.enabled
    ? "enabled"
    : "disabled";

  return (
    <>
      <Button
        size="icon"
        variant="ghost"
        onClick={openMenu}
        aria-label={t("common.actionsFor", { name: displayLabel })}
        disabled={busy}
      >
        <MoreHorizontal className="h-4 w-4" />
      </Button>

      <Modal open={menuOpen} onOpenChange={(o) => { if (!o) setMenuOpen(false); }}>
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{displayLabel}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <div className="space-y-2">
              <FormStatus error={error} />
              {effectiveStatus === "force_disabled" ? (
                <p className="text-sm text-muted-foreground py-2">
                  {t("admin.keys.status.forceDisabled")}
                </p>
              ) : effectiveStatus === "enabled" ? (
                <Button variant="outline" className="w-full justify-start" onClick={() => void toggle(false)} disabled={busy}>
                  <Power className="mr-2 h-4 w-4" />
                  {t("admin.keys.action.disable")}
                </Button>
              ) : (
                <Button variant="outline" className="w-full justify-start" onClick={() => void toggle(true)} disabled={busy}>
                  <Power className="mr-2 h-4 w-4" />
                  {t("admin.keys.action.enable")}
                </Button>
              )}

              {effectiveStatus !== "force_disabled" && (
                <Button
                  variant="outline"
                  className="w-full justify-start text-warning hover:bg-warning/10"
                  onClick={() => void forceDisable()}
                  disabled={busy}
                >
                  <Ban className="mr-2 h-4 w-4" />
                  {t("admin.keys.action.forceDisable")}
                </Button>
              )}

              {effectiveStatus === "force_disabled" && (
                <Button variant="outline" className="w-full justify-start" onClick={() => void clearForceDisable()} disabled={busy}>
                  <Power className="mr-2 h-4 w-4" />
                  {t("admin.keys.action.removeForceDisable")}
                </Button>
              )}

              <Button
                variant="outline"
                className="w-full justify-start"
                onClick={() => {
                  setRenameValue(displayLabel);
                  setEditExpiresAt(toLocalInput(apiKey.expiresAt));
                  setEditModels(apiKey.allowedModels.join(", "));
                  setRenameError(null);
                  setRenameFieldErrors(null);
                  setMenuOpen(false);
                  setRenameModal(true);
                }}
                disabled={busy}
              >
                <Pencil className="mr-2 h-4 w-4" />
                {t("common.edit")}
              </Button>

              <div className="border-t border-border pt-2">
                <Button
                  variant="ghost"
                  className="w-full justify-start text-destructive hover:bg-destructive/10"
                  onClick={() => {
                    setError(null);
                    setDeleteOpen(true);
                  }}
                  disabled={busy}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  {t("common.delete")}
                </Button>
              </div>
            </div>
          </ModalBody>
        </ModalContent>
      </Modal>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(o) => { if (!busy) setDeleteOpen(o); }}
        title={t("admin.confirmDelete.title")}
        description={t("admin.keys.action.confirmDelete")}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        destructive
        busy={busy}
        error={error}
        onConfirm={confirmRemove}
      />

      <Modal open={renameModal} onOpenChange={(o) => { if (!o) setRenameModal(false); }}>
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{t("dashboard.keyActions.editTitle")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <div className="space-y-3">
              <Input
                label={t("admin.keys.create.label")}
                value={renameValue}
                onChange={(e) => {
                  setRenameValue(e.target.value);
                  setRenameError(null);
                }}
                error={renameError ?? renameFieldError("label")}
                maxLength={64}
              />
              <Input
                label={t("dashboard.createKey.expiresAt")}
                type="datetime-local"
                value={editExpiresAt}
                onChange={(e) => setEditExpiresAt(e.target.value)}
                disabled={Boolean(apiKey.planId)}
                error={renameFieldError("expiresAt")}
              />
              {!apiKey.planId && (
                <Input
                  label={t("admin.keys.create.allowedModels")}
                  labelHint={t("admin.keys.create.allowedModelsHint")}
                  value={editModels}
                  onChange={(e) => setEditModels(e.target.value)}
                  error={renameFieldError("allowedModels")}
                />
              )}
              {otherRenameFieldErrors.length > 0 && (
                <ul className="list-disc pl-4 text-xs text-destructive">
                  {otherRenameFieldErrors.map(([field, messages]) => (
                    <li key={field}>
                      {field}: {messages.join("; ")}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setRenameModal(false)}>
                  {t("common.cancel")}
                </Button>
                <Button
                  loading={renameLoading}
                  onClick={async () => {
                    const trimmed = renameValue.trim();
                    if (!trimmed) {
                      setRenameError(t("admin.keys.rename.errorEmpty"));
                      return;
                    }
                    if (trimmed.length > 64) {
                      setRenameError(t("admin.keys.rename.errorTooLong"));
                      return;
                    }
                    setRenameLoading(true);
                    setRenameError(null);
                    setRenameFieldErrors(null);
                    try {
                      const label = trimmed === displayLabel ? apiKey.label : trimmed;
                      await adminApi.keys.update(apiKey.id, {
                        label,
                        expiresAt: editExpiresAt ? new Date(editExpiresAt).toISOString() : null,
                        ...(apiKey.planId
                          ? {}
                          : {
                              allowedModels: editModels
                                .split(",")
                                .map((s) => s.trim())
                                .filter(Boolean),
                            }),
                      });
                      setRenameModal(false);
                      router.refresh();
                    } catch (err) {
                      if (err instanceof ApiClientError) {
                        setRenameError(apiErrorMessage(t, err.code, err.message));
                        setRenameFieldErrors(err.fieldErrors ?? null);
                      } else {
                        setRenameError(t("common.networkError"));
                      }
                    } finally {
                      setRenameLoading(false);
                    }
                  }}
                >
                  {t("common.save")}
                </Button>
              </div>
            </div>
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
}