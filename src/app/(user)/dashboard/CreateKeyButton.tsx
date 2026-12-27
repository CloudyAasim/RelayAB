"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { KeyRound, Plus } from "lucide-react";

export interface UserAllocation {
  maxActiveKeys: number;
  activeKeyCount: number;
  /** `null` = every model; `[]` = none. */
  allowedModels: string[] | null;
}

interface Props {
  allocation: UserAllocation | null;
  label?: ReactNode;
  /**
   * Where the new key is minted. Plan keys are created through the plan's own
   * route so the credential is bound to that plan from the start; everything
   * else — the form, the cap check, the one-time plaintext dialog — is shared.
   */
  endpoint?: string;
  /** Plan keys carry their own model binding and do not narrow models. */
  narrowable?: boolean;
}

export function CreateKeyButton({
  allocation,
  label,
  endpoint = "/api/user/keys",
  narrowable = true,
}: Props) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [keyLabel, setKeyLabel] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [allowedModels, setAllowedModels] = useState("");
  const [plainKey, setPlainKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const atCap =
    allocation !== null &&
    allocation.maxActiveKeys > 0 &&
    allocation.activeKeyCount >= allocation.maxActiveKeys;

  function reset() {
    setKeyLabel("");
    setExpiresAt("");
    setAllowedModels("");
    setPlainKey(null);
    setError(null);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: keyLabel,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
          ...(narrowable
            ? {
                allowedModels: allowedModels
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
              }
            : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | {
            ok: boolean;
            data?: { plainKey?: string };
            error?: { code?: string; message?: string };
          }
        | null;
      if (!data?.ok) {
        setError(
          apiErrorMessage(t, data?.error?.code, data?.error?.message ?? t("common.failed")),
        );
        return;
      }
      setPlainKey(data.data?.plainKey ?? null);
    } catch {
      setError(t("common.networkError"));
    } finally {
      setLoading(false);
    }
  }

  function handleClose() {
    setOpen(false);
    if (plainKey) router.refresh();
    reset();
  }

  return (
    <>
      <Button
        onClick={() => {
          reset();
          setOpen(true);
        }}
        disabled={atCap}
        title={atCap ? t("dashboard.createKey.atCap") : undefined}
      >
        {label ?? (
          <>
            <Plus className="mr-1.5 h-4 w-4" />
            {t("dashboard.createKey.button")}
          </>
        )}
      </Button>
      <Modal open={open} onOpenChange={(o) => { if (!o) (handleClose)(); }}>
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{
          plainKey ? t("dashboard.createKey.created") : t("dashboard.createKey.button")
        }</ModalTitle>
          </ModalHeader>
          <ModalBody>
            {plainKey ? (
              <div className="space-y-3">
                <p className="text-sm text-foreground">{t("dashboard.createKey.createdNotice")}</p>
                <div className="relative rounded-md border border-primary/30 bg-primary/5 p-3 font-mono text-xs break-all select-all">
                  {plainKey}
                </div>
                <p className="text-xs text-muted-foreground">{t("dashboard.createKey.createdHint")}</p>
                <div className="flex justify-end pt-2">
                  <Button onClick={handleClose}>
                    {t("common.close")}
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={onSubmit} className="space-y-4">
                <Input
                  label={t("admin.keys.create.label")}
                  required
                  value={keyLabel}
                  onChange={(e) => setKeyLabel(e.target.value)}
                  placeholder={t("dashboard.createKey.labelPlaceholder")}
                />
                <Input
                  label={t("dashboard.createKey.expiresAtWithHint", {
                    hint: t("dashboard.createKey.expiresAtHint"),
                  })}
                  type="datetime-local"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                />
                {narrowable && (
                  <Input
                    label={t("admin.keys.create.allowedModels")}
                    labelHint={t("admin.keys.create.allowedModelsHint")}
                    value={allowedModels}
                    onChange={(e) => setAllowedModels(e.target.value)}
                  />
                )}

                <div className="rounded-md border border-border bg-muted/40 p-3 text-xs space-y-1.5">
                  <div className="flex items-center gap-1.5 font-medium text-foreground">
                    <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
                    {t("dashboard.createKey.inheritsTitle")}
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t("dashboard.createKey.inheritsModels")}</span>
                    <span className="font-medium text-foreground">
                      {allocation && allocation.allowedModels !== null
                        ? allocation.allowedModels.length > 0
                          ? allocation.allowedModels.join(", ")
                          : t("models.summary.none")
                        : t("dashboard.createKey.allModels")}
                    </span>
                  </div>
                  {allocation && allocation.maxActiveKeys > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t("dashboard.createKey.activeKeys")}</span>
                      <span className="font-medium text-foreground">
                        {allocation.activeKeyCount} / {allocation.maxActiveKeys}
                      </span>
                    </div>
                  )}
                </div>

                {error && (
                  <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {error}
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setOpen(false);
                      reset();
                    }}
                  >
                    {t("common.cancel")}
                  </Button>
                  <Button type="submit" loading={loading}>
                    {t("admin.keys.create.submit")}
                  </Button>
                </div>
              </form>
            )}
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
}
