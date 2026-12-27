"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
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

  async function toggle(enabled: boolean) {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/keys/${apiKey.id}/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      const data = await res.json();
      if (!data.ok) alert(apiErrorMessage(t, data.error?.code, data.error?.message ?? t("admin.keys.action.failed")));
      else window.location.reload();
    } catch {
      alert(t("common.networkError"));
    } finally {
      setLoading(false);
    }
  }

  async function forceDisable() {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/keys/${apiKey.id}/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false, forceDisabled: true }),
      });
      const data = await res.json();
      if (!data.ok) alert(apiErrorMessage(t, data.error?.code, data.error?.message ?? t("admin.keys.action.failed")));
      else window.location.reload();
    } catch {
      alert(t("common.networkError"));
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
      const res = await fetch(`/api/admin/keys/${apiKey.id}/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceDisabled: false }),
      });
      const data = await res.json();
      if (!data.ok) alert(apiErrorMessage(t, data.error?.code, data.error?.message ?? t("admin.keys.action.failed")));
      else window.location.reload();
    } catch {
      alert(t("common.networkError"));
    } finally {
      setLoading(false);
    }
  }

  async function remove() {
    if (!confirm(t("admin.keys.action.confirmDelete"))) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/keys/${apiKey.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!data.ok) alert(apiErrorMessage(t, data.error?.code, data.error?.message ?? t("admin.keys.action.failed")));
      else window.location.reload();
    } catch {
      alert(t("common.networkError"));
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
                  className="w-full justify-start text-orange-600 hover:text-orange-700"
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
                error={renameError ?? undefined}
                maxLength={64}
              />
              <Input
                label={t("dashboard.createKey.expiresAt")}
                type="datetime-local"
                value={editExpiresAt}
                onChange={(e) => setEditExpiresAt(e.target.value)}
                disabled={Boolean(apiKey.planId)}
              />
              {!apiKey.planId && (
                <Input
                  label={t("admin.keys.create.allowedModels")}
                  labelHint={t("admin.keys.create.allowedModelsHint")}
                  value={editModels}
                  onChange={(e) => setEditModels(e.target.value)}
                />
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
                      const res = await fetch(`/api/admin/keys/${apiKey.id}`, {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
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
                        }),
                      });
                      const json = await res.json();
                      if (!res.ok || !json.ok) {
                        setRenameError(
                          apiErrorMessage(t, json?.error?.code, t("common.failed")),
                        );
                        return;
                      }
                      setRenameModal(false);
                      window.location.reload();
                    } catch {
                      setRenameError(apiErrorMessage(t, undefined, t("common.failed")));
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
