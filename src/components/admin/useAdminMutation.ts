"use client";

/**
 * src/components/admin/useAdminMutation.ts
 *
 * One shape for every admin write: a single in-flight request, an in-place
 * localized error, and a soft refresh on success.
 *
 * The row menus used to close themselves before the request answered and then
 * report failure through a browser alert, so the error landed nowhere near the
 * row that caused it; success forced a full page reload, which threw away the
 * reader's expanded rows and scroll position. This keeps the surface open
 * while the request runs, holds the failure sentence for the caller to render
 * beside the control, and on success asks Next to re-render the server tree in
 * place (`router.refresh`) so expansion and scroll survive.
 *
 * `run` refuses to start a second request while one is in flight, so a double
 * click cannot fire the same mutation twice.
 */
import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";

export function useAdminMutation() {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const describe = useCallback(
    (err: unknown): string => {
      if (!(err instanceof ApiClientError)) return t("common.networkError");
      const base = apiErrorMessage(t, err.code, err.message);
      const fields = Object.entries(err.fieldErrors ?? {}).flatMap(([field, messages]) =>
        messages.map((message) => `${field}: ${message}`),
      );
      return fields.length > 0 ? `${base} (${fields.join("; ")})` : base;
    },
    [t],
  );

  /**
   * Run one mutation. Returns `true` on success (after a soft refresh), `false`
   * on failure (with `error` set for in-place rendering). A concurrent call is
   * ignored and returns `false` without touching state.
   */
  const run = useCallback(
    async (fn: () => Promise<unknown>): Promise<boolean> => {
      if (inFlight.current) return false;
      inFlight.current = true;
      setBusy(true);
      setError(null);
      try {
        await fn();
        router.refresh();
        return true;
      } catch (err) {
        setError(describe(err));
        return false;
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [describe, router],
  );

  return { busy, error, setError, run, describe };
}