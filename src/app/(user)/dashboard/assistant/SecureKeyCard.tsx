"use client";

/**
 * Secure API-key input requested by the assistant.
 *
 * The secret typed here goes straight to `/api/assistant/secure-keys/[id]` as
 * JSON and is encrypted at rest by the server. It is never placed in chat
 * state, a message, a tool result, or a pending action's args/diff — the
 * assistant only ever receives the opaque key id.
 */
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";

export interface SecureKeyRequestView {
  keyId: string;
  label: string;
  providerName?: string;
  purpose?: string;
  expiresAt: string;
}

interface KeyMeta {
  id: string;
  label: string;
  status: "awaiting" | "stored";
  expiresAt: string;
  enteredAt: string | null;
  expired: boolean;
}

export function SecureKeyCard({
  request,
  onSubmitted,
}: {
  request: SecureKeyRequestView;
  /** Called after the server confirms storage; the caller resumes the turn. */
  onSubmitted?: (keyId: string, label: string) => void;
}) {
  const t = useT();
  const inputId = useId();
  const [secret, setSecret] = useState("");
  const [meta, setMeta] = useState<KeyMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSubmitted, setJustSubmitted] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/assistant/secure-keys/${encodeURIComponent(request.keyId)}`, {
          cache: "no-store",
        });
        const json = (await res.json().catch(() => null)) as
          | { ok?: boolean; data?: { key?: KeyMeta }; error?: { code?: string; message?: string } }
          | null;
        if (!alive) return;
        if (res.ok && json?.data?.key) setMeta(json.data.key);
        else if (res.status === 404) setMeta({ ...request, id: request.keyId, status: "awaiting", enteredAt: null, expired: true } as KeyMeta);
      } catch {
        /* the input still works; the POST reports real failures */
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [request]);

  async function submit(): Promise<void> {
    const value = secret;
    if (!value.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/assistant/secure-keys/${encodeURIComponent(request.keyId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret: value }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; data?: { key?: KeyMeta }; error?: { code?: string; message?: string } }
        | null;
      if (!res.ok || !json?.ok || !json.data?.key) {
        if (res.status === 404 || res.status === 410 || json?.error?.code === "expired") {
          setSecret("");
          setMeta((prev) => ({
            ...(prev ?? {
              id: request.keyId,
              label: request.label,
              status: "awaiting",
              expiresAt: request.expiresAt,
              enteredAt: null,
              expired: false,
            }),
            expired: true,
          }));
          return;
        }
        setError(apiErrorMessage(t, json?.error?.code, json?.error?.message ?? `HTTP ${res.status}`));
        return;
      }
      setSecret("");
      setMeta(json.data.key);
      setJustSubmitted(true);
      onSubmitted?.(request.keyId, request.label);
    } catch {
      setError(t("common.networkError"));
    } finally {
      setBusy(false);
    }
  }

  const expired = meta?.expired === true;
  const stored = meta?.status === "stored" && !expired;

  return (
    <div className="rounded-lg border border-border bg-card p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-foreground">{request.label}</p>
          {request.providerName && (
            <p className="mt-0.5 text-xs text-muted-foreground">{request.providerName}</p>
          )}
        </div>
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {expired
            ? t("assistant.secureKey.expired")
            : stored
              ? t("assistant.secureKey.stored")
              : t("assistant.secureKey.awaiting")}
        </span>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {t("assistant.secureKey.hint")}
      </p>

      {expired ? (
        <p className="mt-2 text-xs text-destructive">{t("assistant.secureKey.expiredHint")}</p>
      ) : stored ? (
        <p className="mt-2 text-xs text-muted-foreground">
          {justSubmitted ? t("assistant.secureKey.submitted") : t("assistant.secureKey.alreadyStored")}
        </p>
      ) : (
        <form
          className="mt-3 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label htmlFor={inputId} className="block text-xs font-medium text-foreground">
            {t("assistant.secureKey.inputLabel")}
          </label>
          <input
            id={inputId}
            type="password"
            autoComplete="off"
            spellCheck={false}
            disabled={loading || busy}
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder="sk-…"
            className="h-11 w-full rounded-md border border-input bg-background px-3 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9"
          />
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" disabled={loading || busy || !secret.trim()}>
              {busy ? t("assistant.secureKey.submitting") : t("assistant.secureKey.submit")}
            </Button>
            <span className="text-xs text-muted-foreground">
              {t("assistant.secureKey.expiresAt", {
                time: new Date(request.expiresAt).toLocaleTimeString(undefined, {
                  hour: "2-digit",
                  minute: "2-digit",
                }),
              })}
            </span>
          </div>
        </form>
      )}
    </div>
  );
}
