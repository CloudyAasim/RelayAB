"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { FormStatus } from "@/components/ui/FormStatus";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { useT } from "@/components/i18n/I18nProvider";
import { useAdminMutation } from "@/components/admin/useAdminMutation";
import { adminApi } from "@/features/admin/api";
import type { PublicUser } from "@/lib/db/types";
import { Check, Copy, MoreHorizontal, KeyRound, Trash2 } from "lucide-react";
import { useCopyFeedback } from "@/components/docs/use-copy-feedback";
import { CopyFeedback } from "@/components/docs/CopyFeedback";
import { resetPasswordAction } from "./actions";

/**
 * UserActions — the row's destructive/one-off actions: reset password, delete.
 * Delete asks through a danger confirm and soft-refreshes; the one-time reset
 * password stays until explicitly acknowledged.
 */
export function UserActions({ user: serverUser }: { user: PublicUser }) {
  const t = useT();
  const router = useRouter();
  const { busy: running, error, setError, run } = useAdminMutation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [passwordModal, setPasswordModal] = useState<string | null>(null);
  const { status: copyStatus, copy, reset: resetCopy } = useCopyFeedback();
  const [resetError, setResetError] = useState<string | null>(null);
  const [isResetting, startResetTransition] = useTransition();

  async function runReset() {
    setResetError(null);
    // A repeated reset for the same user must not inherit the last copy state.
    resetCopy();
    startResetTransition(async () => {
      try {
        const fd = new FormData();
        fd.set("userId", serverUser.id);
        const result = await resetPasswordAction(fd);
        resetCopy();
        setPasswordModal(result.generatedPassword);
        setMenuOpen(false);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg.includes("NEXT_REDIRECT") || msg.includes("NEXT_NOT_FOUND")) return;
        setResetError(t("admin.users.action.failed"));
      }
    });
  }

  async function confirmRemove() {
    const ok = await run(() => adminApi.users.remove(serverUser.id));
    if (ok) {
      setDeleteOpen(false);
      setMenuOpen(false);
    }
  }

  return (
    <>
      <Button
        size="icon"
        variant="ghost"
        onClick={() => { setError(null); setResetError(null); setMenuOpen(true); }}
        aria-label={t("common.actionsFor", { name: serverUser.username })}
        disabled={running}
      >
        <MoreHorizontal className="h-4 w-4" />
      </Button>

      <Modal open={menuOpen} onOpenChange={(o) => { if (!o) setMenuOpen(false); }}>
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{serverUser.username}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <div className="space-y-2">
              <FormStatus error={error} />
              <Button
                variant="outline"
                className="w-full justify-start"
                onClick={runReset}
                disabled={isResetting || running}
              >
                <KeyRound className="mr-2 h-4 w-4" />
                {t("admin.users.action.resetPassword")}
              </Button>

              <div className="border-t border-border pt-2">
                <Button
                  variant="ghost"
                  className="w-full justify-start text-destructive hover:bg-destructive/10"
                  onClick={() => { setError(null); setDeleteOpen(true); }}
                  disabled={running}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  {t("common.delete")}
                </Button>
              </div>

              {resetError && <FormStatus error={resetError} />}
            </div>
          </ModalBody>
        </ModalContent>
      </Modal>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={(o) => { if (!running) setDeleteOpen(o); }}
        title={t("admin.confirmDelete.title")}
        description={t("admin.users.action.confirmDelete")}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        destructive
        busy={running}
        error={error}
        onConfirm={confirmRemove}
      />

      <Modal
        open={passwordModal !== null}
        onOpenChange={(o) => {
          // The reset password is shown once; an accidental overlay/Escape close
          // must not drop it. Only the explicit close clears it.
          if (!o) return;
        }}
      >
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{t("admin.users.action.passwordReset")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">{serverUser.username}</p>
              {passwordModal && (
                <>
                <div className="relative rounded-md border border-warning/30 bg-warning/10 p-3 pr-12 font-mono text-sm break-all select-all">
                  {passwordModal}
                  <button
                    type="button"
                    onClick={() => void copy(passwordModal)}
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
                </>
              )}
              <p className="text-xs text-muted-foreground">
                {t("admin.users.action.passwordResetHint")}
              </p>
              <div className="flex justify-end pt-2">
                <Button onClick={() => { resetCopy(); setPasswordModal(null); router.refresh(); }}>{t("common.close")}</Button>
              </div>
            </div>
          </ModalBody>
        </ModalContent>
      </Modal>
    </>
  );
}