"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

interface Props {
  currentUrl: string;
  /** Which setting this form writes; both are operational URLs. */
  field?: "publicUrl" | "consoleUrl";
  placeholder?: string;
}

export function SettingsForm({
  currentUrl,
  field = "publicUrl",
  placeholder = "https://api.example.com",
}: Props) {
  const t = useT();
  const router = useRouter();
  const [url, setUrl] = useState(currentUrl);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]> | null>(null);
  const [success, setSuccess] = useState(false);
  const generation = useRef(0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const gen = generation.current;
    setLoading(true);
    setError(null);
    setFieldErrors(null);
    setSuccess(false);

    try {
      // Sending only this field keeps the two URL forms independent — saving
      // one must not rewrite the other from whatever this form is holding.
      // An empty string is explicit: clear the stored override so the
      // environment (or the default) can take over again.
      await adminApi.settings.update({ [field]: url.trim() });
      if (generation.current === gen) setSuccess(true);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldErrors(err.fieldErrors ?? null);
        setError(err.fieldErrors?.[field]?.length ? null : apiErrorMessage(t, err.code, err.message));
      } else {
        setError(t("common.networkError"));
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Input
        type="url"
        label={field === "consoleUrl" ? t("admin.settings.consoleUrl") : t("admin.settings.publicUrl")}
        error={fieldErrors?.[field]?.[0]}
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          setSuccess(false);
          generation.current += 1;
        }}
        placeholder={placeholder}
      />

      {error && <p className="text-sm text-destructive">{error}</p>}
      {success && <p className="text-sm text-success">{t("common.success")}</p>}

      <Button type="submit" loading={loading}>
        {t("common.save")}
      </Button>
    </form>
  );
}
