"use client";

/**
 * src/components/admin/useSettingsSave.ts
 *
 * Saving one slice of the settings, from one form.
 *
 * These used to be one component with one button over three unrelated groups of
 * fields, which meant saving the site name also rewrote the custom pages and
 * the model notes from whatever the form happened to be holding. The endpoint
 * only writes the keys present in the body, so the fix is not in the API — it is
 * in each form sending only its own fields, which is what this makes obvious
 * and what the tests pin.
 */
import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";

export interface SettingsSaveMessage {
  ok: boolean;
  text: string;
}

export function useSettingsSave() {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<SettingsSaveMessage | null>(null);
  // Bumped on every edit so an in-flight save cannot report success for a
  // value the operator has already changed.
  const generation = useRef(0);

  /**
   * `payload` is the whole request body, and it must carry only this form's
   * fields. Anything omitted is left exactly as it is on the server.
   */
  async function save(payload: Record<string, unknown>): Promise<boolean> {
    const gen = generation.current;
    setBusy(true);
    setMessage(null);
    try {
      await adminApi.settings.update(payload);
      if (generation.current === gen) setMessage({ ok: true, text: t("common.success") });
      router.refresh();
      return true;
    } catch (err) {
      if (err instanceof ApiClientError) {
        const base = apiErrorMessage(t, err.code, err.message);
        const fields = Object.entries(err.fieldErrors ?? {}).flatMap(([field, messages]) =>
          messages.map((message) => `${field}: ${message}`),
        );
        setMessage({
          ok: false,
          text: fields.length > 0 ? `${base} (${fields.join("; ")})` : base,
        });
      } else {
        setMessage({ ok: false, text: t("common.networkError") });
      }
      return false;
    } finally {
      setBusy(false);
    }
  }

  const reset = useCallback(() => {
    generation.current += 1;
    setMessage(null);
  }, []);

  return { save, busy, message, reset };
}
