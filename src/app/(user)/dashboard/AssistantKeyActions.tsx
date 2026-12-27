"use client";

/**
 * The ⋮ menu of the assistant's own row in the dashboard key list.
 *
 * This row is where the account-level credential lives: create it, switch it
 * on or off, rebuild it, remove it. It used to be a card on the settings
 * screen, where it had nothing to sit next to; moving it here puts it beside
 * the keys whose identity and lifetime are managed the same way, and gives the
 * assistant key a row of its own so it is actually visible in the list.
 *
 * No props: the panel reads and writes the shared credential store, so the row
 * this menu opens from is not the source of truth for its contents.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { useT } from "@/components/i18n/I18nProvider";
import { AccountCredentialPanel } from "@/lib/assistant/CredentialPanel";
import { useCredentialStore } from "@/lib/assistant/credential-store";
import { MoreHorizontal } from "lucide-react";

export function AssistantKeyActions({
  initialNeeds = false,
  initialSuppressed = false,
}: {
  /** Server-rendered answer, so the button is there on the first paint. */
  initialNeeds?: boolean;
  /** Server-rendered dismissal state for the enable prompt. */
  initialSuppressed?: boolean;
} = {}) {
  const t = useT();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const {
    data: credentialState,
    loaded: credentialLoaded,
    busy: credentialBusy,
    mutate: mutateCredential,
  } = useCredentialStore();

  /**
   * A new account used to see only a ⋮ on this row and never found that the
   * assistant credential had to be created and switched on there. When it is
   * missing or off, put the action in words at the front of the cell: one
   * press creates (and enables) or switches it on, and a failure opens the
   * full panel so the store's error is visible instead of silent.
   */
  async function quickEnable(): Promise<void> {
    const action = credentialState.created ? "enable" : "create";
    const ok = await mutateCredential(action);
    if (ok) router.refresh();
    else setMenuOpen(true);
  }

  const needsCredential = credentialLoaded
    ? !(credentialState.created && credentialState.enabled)
    : initialNeeds;
  const promptSuppressed = credentialLoaded
    ? credentialState.promptMuted || credentialState.promptClosed
    : initialSuppressed;

  return (
    // Same wrapper as `UserKeyActions`, left-aligned for the same reason: the
    // 「操作」 header is a word, so it sits on the column's left edge — pushing
    // the cells to the right edge put that word above the ⋮ while the primary
    // button sat at the far left of the same cell.
    <div className="flex items-center gap-2">
      {needsCredential && !promptSuppressed && (
        <Button
          size="sm"
          className="whitespace-nowrap"
          disabled={credentialBusy !== null}
          onClick={() => void quickEnable()}
        >
          {credentialBusy === "create"
            ? t("assistant.credential.creating")
            : credentialBusy === "enable"
              ? t("assistant.credential.enabling")
              : credentialState.created
                ? t("assistant.credential.enableNow")
                : t("dashboard.assistantKey.rowAction")}
        </Button>
      )}
      <Button
        size="icon"
        variant="ghost"
        onClick={() => setMenuOpen(true)}
        aria-label={t("common.actionsFor", {
          name: t("settings.assistantCredential.title"),
        })}
      >
        <MoreHorizontal className="h-4 w-4" />
      </Button>

      <Modal open={menuOpen} onOpenChange={(o) => { if (!o) (() => setMenuOpen(false))(); }}>
        <ModalContent>
          <ModalHeader>
            <ModalTitle>{t("settings.assistantCredential.title")}</ModalTitle>
          </ModalHeader>
          <ModalBody>
            {/* The row's prefix and status badge are server-rendered, so they only
                catch up when the server is asked again. */}
            <AccountCredentialPanel plain onChanged={() => router.refresh()} />
          </ModalBody>
        </ModalContent>
      </Modal>
    </div>
  );
}
