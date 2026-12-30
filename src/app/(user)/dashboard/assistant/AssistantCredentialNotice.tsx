"use client";

/**
 * The notice that says "this needs the account identity, and here is where you
 * turn it on".
 *
 * Two places raise it — the call mode at the top of the settings panel and the
 * deployment's search service further down — so it lives in one component and
 * the call sites cannot drift apart. The media provider editor uses it too for
 * the account-identity auth mode.
 */
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";

export function CredentialNotice({
  text,
  loading,
  onEnable,
  onCreate,
  className,
}: {
  text: string;
  loading: boolean;
  /** When the credential exists but is switched off, unlock it here. */
  onEnable?: () => void;
  /** When no credential exists yet, create (and switch on) it here. */
  onCreate?: () => void;
  className?: string;
}) {
  const t = useT();
  return (
    <p
      className={
        className ??
        "mt-1.5 space-y-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-xs text-warning-foreground dark:text-warning"
      }
    >
      <span className="block">{loading ? t("assistant.settings.wayAccountLoading") : text}</span>
      {!loading && (
        <span className="flex flex-wrap items-center gap-2">
          {(onCreate || onEnable) && (
            <Button type="button" size="sm" onClick={onCreate ?? onEnable}>
              {onCreate ? t("assistant.credential.create") : t("assistant.credential.enableNow")}
            </Button>
          )}
          <Link href="/dashboard#assistant-key" className="underline underline-offset-2">
            {t("assistant.settings.wayAccountGo")}
          </Link>
        </span>
      )}
    </p>
  );
}
