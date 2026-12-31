"use client";

/**
 * The assistant credential's independent, lightweight entry on the dashboard.
 *
 * An uncreated credential is not a key yet, so it is not a row in the key list
 * (and not counted there). It gets this one quiet line above the list with the
 * single button that creates and enables it. No dismissal, no manage menu —
 * those belong to a credential that exists.
 */
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { useCredentialStore } from "@/lib/assistant/credential-store";

export function AssistantCreateEntry() {
  const t = useT();
  const router = useRouter();
  const { data: state, loaded, busy, error, mutate } = useCredentialStore();

  const created = loaded ? state.created : false;
  const usable = loaded ? state.created && state.enabled : false;
  if (usable) return null;

  const action = created ? "enable" : "create";
  const label =
    busy === "create"
      ? t("assistant.credential.creating")
      : busy === "enable"
        ? t("assistant.credential.enabling")
        : created
          ? t("assistant.credential.enableNow")
          : t("dashboard.assistantKey.rowCreate");

  return (
    <div className="mb-3 rounded-md border border-border bg-card px-3 py-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <p className="min-w-0 break-words text-sm font-medium text-foreground">
            {t("dashboard.assistantKey.promptTitle")}
          </p>
        </div>
        <Button
          size="sm"
          className="w-full shrink-0 sm:w-auto"
          disabled={busy !== null}
          onClick={async () => {
            const ok = await mutate(action);
            if (ok) router.refresh();
          }}
        >
          {label}
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-1 break-words text-xs text-destructive">
          {apiErrorMessage(t, error.code, error.message)}
        </p>
      )}
    </div>
  );
}
