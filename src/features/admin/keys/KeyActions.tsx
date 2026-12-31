"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";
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
  const [loading, setLoading] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // Edit state: label, expiry and per-key model narrowing.
  const [renameModal, setRenameModal] = useState(false);
  const [renameValue, setRenameValue] = useState(apiKey.label);
  const [editExpiresAt, setEditExpiresAt] = useState(toLocalInput(apiKey.expiresAt));
  const [editModels, setEditModels] = useState(apiKey.allowedModels.join(", "));
  const [renameError, setRenameError] = useState<string | null>(null);
  /** Per-field sentences from a `validation_failed` envelope, keyed by field name. */
  const [renameFieldErrors, setRenameFieldErrors] = useState<Record<string, string[]> | null>(null);
  const [renameLoading, setRenameLoading] = useState(false);
  /**
   * What this key is called, in the reader's language.
   *
   * The assistant's own credential carries a stored marker, and it is translated
   * on the way to the screen — so the rename form opens with the *translated*
   * name, and saving it unchanged has to put the stored marker back rather
   * than write the translation into the row.
   */
  const displayLabel = assistantKeyLabel(apiKey.label, t);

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

  /** The first sentence the server wrote about one field, if it wrote any. */
  function renameFieldError(field: string): string | undefined {
    return renameFieldErrors?.[field]?.[0];
  }

  /** Field sentences with no input of their own in the rename dialog. */
  const otherRenameFieldErrors = Object.entries(renameFieldErrors ?? {}).filter(
    ([field]) => !["label", "expiresAt", "allowedModels"].includes(field),
  );

  async function toggle(enabled: boolean) {
    setLoading(true);
    try {
      await adminApi.keys.toggle(apiKey.id, { enabled });
      window.location.reload();
    } catch (err) {
      alert(describeFailure(err));
    } finally {
      setLoading(false);
    }
  }

  async function forceDisable() {
    setLoading(true);
    try {
      // The admin override rides the same endpoint as the key's own switch:
      // the key goes off *and* the flag that keeps it off is set.
      await adminApi.keys.toggle(apiKey.id, { enabled: false, forceDisabled: true });
      window.location.reload();
    } catch (err) {
      alert(describeFailure(err));
    } finally {
      setLoading(false);
    }
  }

  /**
   * Lift an admin force-disable.
   *
   * This previously reused `toggle(false)`, which only sends `{enabled:false}`
   * — the `forceDisabled` flag was never cleared, so the action looked like a
   * no-op. The key stays disabled afterwards; the admin can enable it with the
   * regular button once the flag is gone.
   */
  async function clearForceDisable() {
    setLoading(true);
    try {
      // Only the flag: the key stays off, and the regular button can switch it
      // on again once the override is gone.
      await adminApi.keys.toggle(apiKey.id, { forceDisabled: false });
      window.location.reload();
    } catch (err) {
      alert(describeFailure(err));
    } finally {
      setLoading(false);
    }
  }

  async function remove() {
    if (!confirm(t("admin.keys.action.confirmDelete"))) return;
    setLoading(true);
    try {
      await adminApi.keys.remove(apiKey.id);
      window.location.reload();
    } catch (err) {
      alert(describeFailure(err));
    } finally {
      setLoading(false);
    }
  }

  // Determine effective status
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
        onClick={() => setMenuOpen(true)}
        aria-label={t("common.actionsFor", { name: displayLabel })}
        disabled={loading}
      >
        <MoreHorizontal className="h-4 w-4" />
      </Button>

      {/* Action Menu Modal */}
      <Modal open={menuOpen} onOpenChange={(o) => { if (!o) (() => setMenuOpen(false))(); }}>
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{displayLabel}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <div className="space-y-2">
              {effectiveStatus === "force_disabled" ? (
                <p className="text-sm text-muted-foreground py-2">
                  {t("admin.keys.status.forceDisabled")}
                </p>
              ) : effectiveStatus === "enabled" ? (
                <Button
                  variant="outline"
                  className="w-full justify-start"
                  onClick={() => {
                    setMenuOpen(false);
                    toggle(false);
                  }}
                  disabled={loading}
                >
                  <Power className="mr-2 h-4 w-4" />
                  {t("admin.keys.action.disable")}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  className="w-full justify-start"
                  onClick={() => {
                    setMenuOpen(false);
                    toggle(true);
                  }}
                  disabled={loading}
                >
                  <Power className="mr-2 h-4 w-4" />
                  {t("admin.keys.action.enable")}
                </Button>
              )}

              {/* Force-disable is an admin override over the key's own state, so it
                  must be available even when the key is already disabled —
                  otherwise the admin has to enable it first just to lock it. */}
              {effectiveStatus !== "force_disabled" && (
                <Button
                  variant="outline"
                  className="w-full justify-start text-warning hover:bg-warning/10"
                  onClick={() => {
                    setMenuOpen(false);
                    forceDisable();
                  }}
                  disabled={loading}
                >
                  <Ban className="mr-2 h-4 w-4" />
                  {t("admin.keys.action.forceDisable")}
                </Button>
              )}

              {effectiveStatus === "force_disabled" && (
                <Button
                  variant="outline"
                  className="w-full justify-start"
                  onClick={() => {
                    setMenuOpen(false);
                    clearForceDisable();
                  }}
                  disabled={loading}
                >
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
                disabled={loading}
              >
                <Pencil className="mr-2 h-4 w-4" />
                {t("common.edit")}
              </Button>

              <div className="border-t border-border pt-2">
                <Button
                  variant="ghost"
                  className="w-full justify-start text-destructive hover:bg-destructive/10"
                  onClick={() => {
                    setMenuOpen(false);
                    remove();
                  }}
                  disabled={loading}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  {t("common.delete")}
                </Button>
              </div>
            </div>
          </ModalBody>
        </ModalContent>
      </Modal>

      <Modal open={renameModal} onOpenChange={(o) => { if (!o) (() => setRenameModal(false))(); }}>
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
                      /**
                       * The stored value, not the translation.
                       *
                       * The form was opened with the translated name, so saving it
                       * unchanged would write the translation into the row — and the
                       * marker would be gone, in every language. Unchanged means
                       * unchanged: the stored marker goes back.
                       */
                      const label = trimmed === displayLabel ? apiKey.label : trimmed;
                      // A plan key's model narrowing belongs to the plan, so this
                      // form never sends one for it.
                      await adminApi.keys.update(apiKey.id, {
                        label,
                        expiresAt: editExpiresAt
                          ? new Date(editExpiresAt).toISOString()
                          : null,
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
                      window.location.reload();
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
