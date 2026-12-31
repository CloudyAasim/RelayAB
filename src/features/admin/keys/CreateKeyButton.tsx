"use client";

import { useId, useState } from "react";
import { FormField } from "@/components/shared/FormField";
import { useRouter } from "next/navigation";
import { Check, Copy } from "lucide-react";
import { useCopyFeedback } from "@/components/docs/use-copy-feedback";
import { CopyFeedback } from "@/components/docs/CopyFeedback";
import { FormStatus } from "@/components/ui/FormStatus";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";
import { formatUserIdentity } from "@/lib/user-identity";

interface UserOpt { id: string; displayName?: string; username: string; }

export function CreateKeyButton({ users }: { users: UserOpt[] }) {
  const t = useT();
  const router = useRouter();
  const userIdField = useId();
  const [open, setOpen] = useState(false);
  const { status: copyStatus, copy, reset: resetCopy } = useCopyFeedback();
  const [userId, setUserId] = useState(users[0]?.id ?? "");
  const [label, setLabel] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [allowedModels, setAllowedModels] = useState("");
  const [plainKey, setPlainKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Per-field sentences from a `validation_failed` envelope, keyed by field name. */
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]> | null>(null);
  const [loading, setLoading] = useState(false);

  function reset() {
    // Cancel any stale copy status/promise from a previous credential.
    resetCopy();
    setLabel(""); setExpiresAt(""); setAllowedModels("");
    setPlainKey(null); setError(null); setFieldErrors(null);
  }

  /** The first sentence the server wrote about one field, if it wrote any. */
  function fieldError(field: string): string | undefined {
    return fieldErrors?.[field]?.[0];
  }

  /** Field sentences with no input of their own in this dialog. */
  const otherFieldErrors = Object.entries(fieldErrors ?? {}).filter(
    ([field]) => !["label", "expiresAt", "allowedModels"].includes(field),
  );

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setFieldErrors(null);
    setLoading(true);
    try {
      const data = await adminApi.keys.create({
        userId,
        label,
        expiresAt: expiresAt || null,
        allowedModels: allowedModels
          ? allowedModels.split(",").map(s => s.trim()).filter(Boolean)
          : undefined,
      });
      // The plaintext key is answered exactly once; it lives in this state
      // until the dialog closes, and `reset()` drops it there.
      resetCopy();
      setPlainKey(data.plainKey ?? null);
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

  return (
    <>
      <Button onClick={() => { reset(); setOpen(true); }}>{t("admin.keys.create")}</Button>
      <Modal
        open={open}
        onOpenChange={(o) => {
          // Never drop a one-time result (or an in-flight generation) on an
          // accidental overlay/Escape close; only the explicit close clears it.
          if (!o) {
            if (plainKey || loading) return;
            setOpen(false);
            reset();
          }
        }}
      >
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{plainKey ? t("admin.keys.created") : t("admin.keys.create")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            {plainKey ? (
              <div className="space-y-3">
                <p className="text-sm text-foreground">{t("admin.keys.createdNotice")}</p>
                <div className="relative rounded-md border border-primary/30 bg-primary/5 p-3 pr-12 font-mono text-xs break-all select-all">
                  {plainKey}
                  <button
                    type="button"
                    onClick={() => void copy(plainKey)}
                    aria-label={copyStatus === "copied" ? t("docs.copy.copied") : t("common.copy")}
                    aria-busy={copyStatus === "copying" || undefined}
                    className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    {copyStatus === "copied" ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                  </button>
                </div>
                <CopyFeedback
                  message={copyStatus === "failed" ? t("docs.copy.failed") : null}
                  className="mt-1"
                />
                <p className="text-xs text-muted-foreground">{t("admin.keys.createdHint")}</p>
                <div className="flex justify-end">
                  <Button onClick={() => { setOpen(false); reset(); router.refresh(); }}>
                    {t("common.close")}
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={onSubmit} className="space-y-3">
                <FormField
                  label={t("admin.keys.create.user")}
                  htmlFor={userIdField}
                  error={fieldError("userId") ?? null}
                >
                  <select
                    id={userIdField}
                    value={userId}
                    onChange={(e) => setUserId(e.target.value)}
                    aria-invalid={fieldError("userId") ? true : undefined}
                    aria-describedby={fieldError("userId") ? `${userIdField}-error` : undefined}
                    className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    required
                  >
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>{formatUserIdentity(u.username, u.displayName)}</option>
                    ))}
                  </select>
                </FormField>
                <Input
                  label={t("admin.keys.create.label")}
                  required
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  error={fieldError("label")}
                />
                <Input
                  label={t("admin.keys.create.expiresAt")}
                  type="datetime-local"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  error={fieldError("expiresAt")}
                />
                <Input
                  label={t("admin.keys.create.allowedModels")}
                  value={allowedModels}
                  onChange={(e) => setAllowedModels(e.target.value)}
                  labelHint={t("admin.keys.create.allowedModelsHint")}
                  error={fieldError("allowedModels")}
                />
                <FormStatus error={error} />
                {otherFieldErrors.length > 0 && (
                  <ul className="list-disc pl-4 text-xs text-destructive">
                    {otherFieldErrors.map(([field, messages]) => (
                      <li key={field}>
                        {field}: {messages.join("; ")}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="ghost" onClick={() => { setOpen(false); reset(); }}>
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
