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
import { LegacyModal as Modal } from "@/components/ui/Modal";
import { useT } from "@/components/i18n/I18nProvider";
import { AccountCredentialPanel } from "@/lib/assistant/CredentialPanel";
import { MoreHorizontal } from "lucide-react";

export function AssistantKeyActions() {
  const t = useT();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    // Same wrapper as `UserKeyActions`, right-aligned for the same reason: the
    // column stretches under `w-full`, so a bare inline button lands at the
    // right edge while the user rows' buttons sat at the left — the ⋮ looked
    // out of line with the rows beneath it.
    <div className="flex items-center justify-end gap-2">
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

      <Modal
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={t("settings.assistantCredential.title")}
      >
        {/* The row's prefix and status badge are server-rendered, so they only
            catch up when the server is asked again. */}
        <AccountCredentialPanel plain onChanged={() => router.refresh()} />
      </Modal>
    </div>
  );
}
