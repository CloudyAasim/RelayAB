"use client";

/**
 * The user's preferred Realtime model.
 *
 * The list only offers models the account may call. Leaving it on the default
 * follows the administrator's configured Realtime model.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";

export interface RealtimeModelChoice {
  id: string;
  label?: string;
}

export function RealtimeModelForm({
  models,
  current,
  adminDefault,
  enabled,
}: {
  models: RealtimeModelChoice[];
  current: string | null;
  adminDefault: string | null;
  enabled: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [value, setValue] = useState(current ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const options = [...models];
  if (value && !options.some((model) => model.id === value)) {
    options.unshift({ id: value, label: value });
  }

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ realtimeModel: value || null }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: { code?: string; message?: string } }
        | null;
      if (json?.ok) {
        setMessage({ ok: true, text: t("settings.realtime.saved") });
        router.refresh();
      } else {
        setMessage({
          ok: false,
          text: apiErrorMessage(t, json?.error?.code, json?.error?.message ?? `HTTP ${res.status}`),
        });
      }
    } catch {
      setMessage({ ok: false, text: t("common.networkError") });
    } finally {
      setBusy(false);
    }
  }

  const followDefault = adminDefault
    ? t("settings.realtime.followDefaultNamed", { model: adminDefault })
    : t("settings.realtime.followDefault");

  return (
    <div className="space-y-3">
      {!enabled && (
        <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
          {t("settings.realtime.disabledNote")}
        </p>
      )}
      <Select
        label={t("settings.realtime.model")}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        disabled={options.length === 0}
        hint={options.length === 0 ? t("settings.realtime.noModels") : undefined}
      >
        <option value="">{followDefault}</option>
        {options.map((model) => (
          <option key={model.id} value={model.id}>
            {model.label && model.label !== model.id ? `${model.label} (${model.id})` : model.id}
          </option>
        ))}
      </Select>
      <div className="flex items-center gap-3">
        <Button type="button" onClick={() => void save()} loading={busy} disabled={busy}>
          {t("settings.realtime.save")}
        </Button>
        {message && (
          <span className={`text-sm ${message.ok ? "text-muted-foreground" : "text-destructive"}`}>
            {message.text}
          </span>
        )}
      </div>
    </div>
  );
}
