"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { FormStatus } from "@/components/ui/FormStatus";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { Switch } from "@/components/ui/Switch";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { meApi } from "@/features/me/api";
import type { ApiKey } from "@/lib/db/types";
import { formatDate } from "@/lib/utils";
import { MoreHorizontal, Edit3, Power, Trash2, Ban } from "lucide-react";

/**
 * Per-row actions for a key the current user OWNS.
 * Includes the status badge because toggle updates it directly.
 */
export function UserKeyActions({
  apiKey,
  timeZone,
}: {
  apiKey: ApiKey;
  /** IANA zone for displaying timestamps in the owner's chosen timezone. */
  timeZone?: string;
}) {
  const t = useT();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [label, setLabel] = useState(apiKey.label);
  const [enabled, setEnabled] = useState(Boolean(apiKey.enabled));
  const [expiresAt, setExpiresAt] = useState(toLocalInput(apiKey.expiresAt));
  const [allowedModels, setAllowedModels] = useState(apiKey.allowedModels.join(", "));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Per-field sentences from a `validation_failed` envelope, keyed by field name. */
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]> | null>(null);

  function reset() {
    setLabel(apiKey.label);
    setEnabled(Boolean(apiKey.enabled));
    setExpiresAt(toLocalInput(apiKey.expiresAt));
    setAllowedModels(apiKey.allowedModels.join(", "));
    setError(null);
    setFieldErrors(null);
  }

  /**
   * One sentence for a failure that has no field of its own to sit under
   * (the menu actions, whose result is shown in place while the menu stays open).
   *
   * Every internal route answers the shared envelope, and `apiFetch` has
   * already turned `{ ok: false, error }` into an `ApiClientError` — so the
   * code is localized here and the field sentences ride along instead of
   * being dropped, which is what a bare `res.json()` read used to do.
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
  function fieldError(field: string): string | undefined {
    return fieldErrors?.[field]?.[0];
  }

  /** Field sentences with no input of their own in this dialog. */
  const otherFieldErrors = Object.entries(fieldErrors ?? {}).filter(
    ([field]) => !["label", "expiresAt", "allowedModels"].includes(field),
  );

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setFieldErrors(null);
    try {
      await meApi.updateKey(apiKey.id, {
        label,
        enabled,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        ...(apiKey.planId
          ? {}
          : {
              allowedModels: allowedModels
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            }),
      });
      setEditOpen(false);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(apiErrorMessage(t, err.code, err.message));
        setFieldErrors(err.fieldErrors ?? null);
      } else {
        setError(t("common.networkError"));
      }
    } finally {
      setLoading(false);
    }
  }

  async function toggle() {
    const newEnabled = !enabled;
    setActionError(null);
    setLoading(true);
    try {
      await meApi.updateKey(apiKey.id, { enabled: newEnabled });
      setEnabled(newEnabled);
      setMenuOpen(false);
      // The Status column and the "active keys" card are server-rendered, so
      // they only catch up when the server is asked again. Without this the row
      // would keep saying "enabled" for a key that was just switched off.
      router.refresh();
    } catch (err) {
      // The menu stays open with the reason in place; alert() put the sentence
      // outside the action that caused it and could not be translated.
      setActionError(describeFailure(err));
    } finally {
      setLoading(false);
    }
  }

  function openDelete() {
    setMenuOpen(false);
    setDeleteError(null);
    setDeleteOpen(true);
  }

  async function remove() {
    setDeleteError(null);
    setLoading(true);
    try {
      await meApi.deleteKey(apiKey.id);
      setDeleteOpen(false);
      router.refresh();
    } catch (err) {
      setDeleteError(describeFailure(err));
    } finally {
      setLoading(false);
    }
  }

  const isForceDisabled = apiKey.forceDisabled === true;

  return (
    // Left-aligned like the 「操作」 header above it: the column is an ordinary
    // text column (see `components/ui/Table.tsx`), and the table stretches the
    // cell to fill `w-full`, so both edges start where the header does. The
    // assistant's row carries the same control at the same edge.
    <div className="flex items-center gap-2">
      {/* Only the menu lives here. The status is drawn once, in the Status
          column — see `components/keys/KeyStatusBadge.tsx` — because a row
          that says "enabled" in two columns, in two different colours, is one
          fact told twice. */}

      <Button
        size="icon"
        variant="ghost"
        onClick={() => {
          setActionError(null);
          setMenuOpen(true);
        }}
        aria-label={t("common.actionsFor", { name: apiKey.label })}
      >
        <MoreHorizontal className="h-4 w-4" />
      </Button>

      <Modal
        open={menuOpen}
        onOpenChange={(o) => {
          if (loading) return;
          setMenuOpen(o);
          if (!o) setActionError(null);
        }}
      >
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{label}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <div className="space-y-2">
              <FormStatus error={actionError} />
              <Button
                variant="outline"
                className="w-full justify-start"
                onClick={() => {
                  setError(null);
                  setFieldErrors(null);
                  setMenuOpen(false);
                  setEditOpen(true);
                }}
              >
                <Edit3 className="mr-2 h-4 w-4" />
                {t("common.edit")}
              </Button>

              {isForceDisabled ? (
                <div className="flex items-center gap-2 px-3 py-2 text-sm text-warning">
                  <Ban className="h-4 w-4" />
                  {t("admin.keys.status.forceDisabled")}
                </div>
              ) : enabled ? (
                <Button
                  variant="outline"
                  className="w-full justify-start"
                  onClick={() => void toggle()}
                  disabled={loading}
                >
                  <Power className="mr-2 h-4 w-4" />
                  {t("admin.keys.action.disable")}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  className="w-full justify-start"
                  onClick={() => void toggle()}
                  disabled={loading}
                >
                  <Power className="mr-2 h-4 w-4" />
                  {t("admin.keys.action.enable")}
                </Button>
              )}

              <div className="border-t border-border pt-2">
                <Button
                  variant="ghost"
                  className="w-full justify-start text-destructive hover:bg-destructive/10"
                  onClick={openDelete}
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

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(o) => {
          if (!loading) setDeleteOpen(o);
        }}
        title={t("admin.confirmDelete.title")}
        description={t("dashboard.keyActions.confirmDelete")}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        destructive
        busy={loading}
        error={deleteError}
        onConfirm={remove}
      />

      <Modal
        open={editOpen}
        onOpenChange={(o) => {
          if (!o && !loading) {
            setEditOpen(false);
            reset();
          }
        }}
      >
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{t("dashboard.keyActions.editTitle")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <form onSubmit={save} className="space-y-4">
              <Input
                label={t("admin.keys.create.label")}
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                error={fieldError("label")}
              />
              <Input
                label={t("dashboard.createKey.expiresAt")}
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                hint={apiKey.expiresAt ? `${t("common.current")}: ${formatDate(apiKey.expiresAt, timeZone)}` : undefined}
                error={fieldError("expiresAt")}
              />
              {!apiKey.planId && (
                <Input
                  label={t("admin.keys.create.allowedModels")}
                  labelHint={t("admin.keys.create.allowedModelsHint")}
                  value={allowedModels}
                  onChange={(e) => setAllowedModels(e.target.value)}
                  error={fieldError("allowedModels")}
                />
              )}
              <label
                htmlFor="api-key-enabled"
                className="flex items-center gap-2 text-sm text-foreground"
              >
                {/* "Is this key live" is a switch, not a checkbox. */}
                <Switch
                  id="api-key-enabled"
                  checked={enabled}
                  onCheckedChange={setEnabled}
                  disabled={isForceDisabled}
                />
                {t("dashboard.keyActions.enabled")}
                {isForceDisabled && (
                  <span className="text-xs text-warning">({t("admin.keys.status.forceDisabled")})</span>
                )}
              </label>
              {error && (
                <div
                  role="alert"
                  className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  {error}
                  {otherFieldErrors.length > 0 && (
                    <ul className="mt-1 list-disc pl-4 text-xs">
                      {otherFieldErrors.map(([field, messages]) => (
                        <li key={field}>
                          {field}: {messages.join("; ")}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="ghost" onClick={() => { setEditOpen(false); reset(); }}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" loading={loading}>
                  {t("common.save")}
                </Button>
              </div>
            </form>
          </ModalBody>
        </ModalContent>
      </Modal>
    </div>
  );
}

function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const tz = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - tz).toISOString().slice(0, 16);
}
