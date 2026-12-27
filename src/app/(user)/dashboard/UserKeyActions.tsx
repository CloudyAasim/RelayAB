"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import { Switch } from "@/components/ui/Switch";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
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
  const [label, setLabel] = useState(apiKey.label);
  const [enabled, setEnabled] = useState(Boolean(apiKey.enabled));
  const [expiresAt, setExpiresAt] = useState(toLocalInput(apiKey.expiresAt));
  const [allowedModels, setAllowedModels] = useState(apiKey.allowedModels.join(", "));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setLabel(apiKey.label);
    setEnabled(Boolean(apiKey.enabled));
    setExpiresAt(toLocalInput(apiKey.expiresAt));
    setAllowedModels(apiKey.allowedModels.join(", "));
    setError(null);
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/user/keys/${apiKey.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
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
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        setError(apiErrorMessage(t, data.error?.code, data.error?.message));
        return;
      }
      setEditOpen(false);
      router.refresh();
    } catch {
      setError(t("common.failed"));
    } finally {
      setLoading(false);
    }
  }

  async function toggle() {
    const newEnabled = !enabled;
    setLoading(true);
    try {
      const res = await fetch(`/api/user/keys/${apiKey.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: newEnabled }),
      });
      const data = await res.json();
      if (!data.ok) {
        alert(apiErrorMessage(t, data.error?.code, data.error?.message));
        return;
      }
      setEnabled(newEnabled);
      setMenuOpen(false);
      // The Status column and the "active keys" card are server-rendered, so
      // they only catch up when the server is asked again. Without this the row
      // would keep saying "enabled" for a key that was just switched off.
      router.refresh();
    } catch {
      alert(t("common.failed"));
    } finally {
      setLoading(false);
    }
  }

  async function remove() {
    if (!confirm(t("dashboard.keyActions.confirmDelete"))) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/user/keys/${apiKey.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!data.ok) alert(apiErrorMessage(t, data.error?.code, data.error?.message));
      else router.refresh();
    } catch {
      alert(t("common.failed"));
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
        onClick={() => setMenuOpen(true)}
        aria-label={t("common.actionsFor", { name: apiKey.label })}
      >
        <MoreHorizontal className="h-4 w-4" />
      </Button>

      <Modal open={menuOpen} onOpenChange={(o) => { if (!o) (() => setMenuOpen(false))(); }}>
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{label}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <div className="space-y-2">
              <Button
                variant="outline"
                className="w-full justify-start"
                onClick={() => {
                  setMenuOpen(false);
                  setEditOpen(true);
                }}
              >
                <Edit3 className="mr-2 h-4 w-4" />
                {t("common.edit")}
              </Button>

              {isForceDisabled ? (
                <div className="flex items-center gap-2 px-3 py-2 text-sm text-orange-600">
                  <Ban className="h-4 w-4" />
                  {t("admin.keys.status.forceDisabled")}
                </div>
              ) : enabled ? (
                <Button
                  variant="outline"
                  className="w-full justify-start"
                  onClick={() => {
                    setMenuOpen(false);
                    toggle();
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
                    toggle();
                  }}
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

      <Modal open={editOpen} onOpenChange={(o) => { if (!o) (() => {
          setEditOpen(false);
          reset();
        })(); }}>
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
              />
              <Input
                label={t("dashboard.createKey.expiresAt")}
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                hint={apiKey.expiresAt ? `${t("common.current")}: ${formatDate(apiKey.expiresAt, timeZone)}` : undefined}
              />
              {!apiKey.planId && (
                <Input
                  label={t("admin.keys.create.allowedModels")}
                  labelHint={t("admin.keys.create.allowedModelsHint")}
                  value={allowedModels}
                  onChange={(e) => setAllowedModels(e.target.value)}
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
                  <span className="text-xs text-orange-600">({t("admin.keys.status.forceDisabled")})</span>
                )}
              </label>
              {error && (
                <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {error}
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
