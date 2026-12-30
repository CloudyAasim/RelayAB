"use client";

/**
 * The top-of-dashboard callout for the assistant credential.
 *
 * The row in the key list is where the credential is managed, but a new account
 * opening the dashboard is not looking for a row to manage — it wants to know
 * why the assistant will not work. A row inside a table (and its ⋮ menu before
 * that) was found by nobody in testing, so the missing piece is said in words
 * above the fold with the one button that fixes it.
 *
 * Renders nothing once the credential exists and is switched on. `initialNeeds`
 * comes from the server so the first paint (before the credential store has
 * answered) already shows the callout for an account that needs it, rather
 * than flashing it in a moment later.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { useCredentialStore } from "@/lib/assistant/credential-store";

export function AssistantCredentialPrompt({
  initialNeeds,
  initialMuted = false,
  initialClosed = false,
  className,
}: {
  initialNeeds: boolean;
  initialMuted?: boolean;
  initialClosed?: boolean;
  className?: string;
}) {
  const t = useT();
  const router = useRouter();
  const { data: state, loaded, busy, error, mutate } = useCredentialStore();

  const needs = loaded ? !(state.created && state.enabled) : initialNeeds;
  const muted = loaded ? state.promptMuted : initialMuted;
  const closed = loaded ? state.promptClosed : initialClosed;
  if (!needs || muted || closed) return null;

  const action = state.created ? "enable" : "create";
  const label =
    busy === "create"
      ? t("assistant.credential.creating")
      : busy === "enable"
        ? t("assistant.credential.enabling")
        : state.created
          ? t("assistant.credential.enableNow")
          : t("dashboard.assistantKey.promptAction");

  async function dismissPrompt(action: "mute_prompt" | "close_prompt"): Promise<void> {
    const ok = await mutate(action);
    if (ok) router.refresh();
  }

  return (
    <section
      className={[
        "flex flex-col gap-2.5 rounded-lg border border-primary/40 bg-primary/5 p-2.5 shadow-paper sm:flex-row sm:items-center sm:p-3",
        className ?? "",
      ]
        .join(" ")
        .trim()}
    >
      {/* Icon and copy share the first row on a phone, with the actions below;
          on wide screens all three sit in one row. */}
      <div className="flex min-w-0 items-start gap-2.5 sm:flex-1 sm:items-center">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Sparkles className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              {t("dashboard.assistantKey.promptTitle")}
            </h2>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void dismissPrompt("close_prompt")}
              aria-label={t("dashboard.assistantKey.promptClose")}
              title={t("dashboard.assistantKey.promptClose")}
              className="-mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40 sm:h-9 sm:w-9"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {t("dashboard.assistantKey.promptDesc")}
          </p>
          {error && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {apiErrorMessage(t, error.code, error.message)}
            </p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={busy !== null}
          onClick={async () => {
            const ok = await mutate(action);
            if (ok) router.refresh();
          }}
        >
          {label}
        </Button>
        <Link
          href="/dashboard/assistant"
          className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          {t("dashboard.assistantKey.goAssistant")}
        </Link>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void dismissPrompt("mute_prompt")}
          className="text-xs text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline disabled:opacity-40"
        >
          {t("dashboard.assistantKey.promptNever")}
        </button>
      </div>
    </section>
  );
}
