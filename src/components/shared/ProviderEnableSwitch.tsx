"use client";

/**
 * The provider's own enable/disable switch, right where the reference puts it.
 * One in-flight request at a time; a failure keeps the previous state and says
 * so in place; success refreshes the server tree. The key is never involved.
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Switch } from "@/components/ui/Switch";
import { FormStatus } from "@/components/ui/FormStatus";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";

/** The five provider kinds, each with its own admin update endpoint. */
export type ProviderKind = "text" | "media" | "search" | "other" | "plans";

/**
 * One switch, five kinds. The kind is a serializable string so a server page
 * can pass it across the boundary (a function it cannot). Each kind PATCHes
 * only { enabled } through its own endpoint; the switch never touches keys.
 */
const ENABLE_UPDATERS: Record<ProviderKind, (id: string, input: { enabled: boolean }) => Promise<unknown>> = {
  text: (id, input) => adminApi.providers.update(id, input),
  media: (id, input) => adminApi.mediaProviders.update(id, input),
  search: (id, input) => adminApi.searchProviders.update(id, input),
  other: (id, input) => adminApi.otherProviders.update(id, input),
  plans: (id, input) => adminApi.plans.update(id, input),
};

export function ProviderEnableSwitch({ kind = "text", id, enabled }: { kind?: ProviderKind; id: string; enabled: boolean }) {
  const t = useT();
  const router = useRouter();
  const [on, setOn] = useState(enabled);
  // Follow the server truth after an edit / refresh, not just the first paint.
  useEffect(() => setOn(enabled), [enabled]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await ENABLE_UPDATERS[kind](id, { enabled: next });
      setOn(next);
      router.refresh();
    } catch (err) {
      // Keep the previous state: never report a success that did not happen.
      setError(
        err instanceof ApiClientError
          ? apiErrorMessage(t, err.code, err.message)
          : t("common.networkError"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="flex flex-col items-end gap-1">
      <Switch
        checked={on}
        disabled={busy}
        onCheckedChange={(next) => void toggle(next)}
        aria-label={t("dashboard.status.enabled")}
      />
      {error && <FormStatus error={error} className="max-w-[16rem]" />}
    </span>
  );
}