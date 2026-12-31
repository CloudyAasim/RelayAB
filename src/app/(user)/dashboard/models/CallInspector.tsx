"use client";

/**
 * src/app/(user)/dashboard/models/CallInspector.tsx
 *
 * The exact wire exchange behind a test call: method, URL, headers, request
 * body, HTTP status, latency, response headers and raw response body.
 *
 * The guided forms answer "does this work"; this answers "what exactly did the
 * gateway send and what exactly came back" — the difference between a model
 * that misbehaves and a tester that sent the wrong field. Credentials are
 * masked in the display and replaced with `$API_KEY` in copied cURL so a
 * request can be reproduced without pasting a secret into a shell history.
 */
import { useState } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { useT } from "@/components/i18n/I18nProvider";
import { CopyFeedback } from "@/components/docs/CopyFeedback";
import { useCopyFeedback } from "@/components/docs/use-copy-feedback";

export interface CallRecord {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  status?: number;
  statusText?: string;
  latencyMs?: number;
  responseHeaders?: Record<string, string>;
  responseBody?: unknown;
  error?: string;
}

const SECRET_HEADER = /^(authorization|x-api-key|api-key|proxy-authorization)$/i;

/** Mask a credential for on-screen display. */
export function redactHeaders(headers: Record<string, string> | undefined): Record<string, string> {
  if (!headers) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (SECRET_HEADER.test(key)) {
      out[key] = /^bearer\s+/i.test(value) ? "Bearer ••••••" : "••••••";
    } else {
      out[key] = value;
    }
  }
  return out;
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** A reproducible curl command, with credentials replaced by `$API_KEY`. */
export function buildCurl(call: CallRecord): string {
  const parts = [`curl -X ${call.method} ${shellQuote(call.url)}`];
  for (const [key, value] of Object.entries(call.headers ?? {})) {
    const shown = SECRET_HEADER.test(key)
      ? /^bearer\s+/i.test(value)
        ? "Bearer $API_KEY"
        : "$API_KEY"
      : value;
    parts.push(`-H ${shellQuote(`${key}: ${shown}`)}`);
  }
  if (call.body !== undefined && call.body !== null && call.body !== "") {
    const text = typeof call.body === "string" ? call.body : JSON.stringify(call.body);
    parts.push(`--data-raw ${shellQuote(text)}`);
  }
  return parts.join(" \\\n  ");
}

function pretty(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function CopyButton({
  text,
  label,
  copiedLabel,
  failedLabel,
}: {
  text: string;
  label: string;
  copiedLabel: string;
  failedLabel: string;
}) {
  const { status, copy } = useCopyFeedback();
  const copied = status === "copied";
  return (
    <span className="inline-flex min-w-0 flex-col items-start gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-1.5"
        aria-busy={status === "copying" || undefined}
        onClick={() => void copy(text)}
      >
        {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
        {copied ? copiedLabel : label}
      </Button>
      {status === "failed" && <CopyFeedback message={failedLabel} />}
    </span>
  );
}

function Block({ title, value, empty }: { title: string; value: string; empty: string }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-xs font-medium text-foreground">{title}</p>
      <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded bg-background p-2 text-xs">
        {value || empty}
      </pre>
    </div>
  );
}

export function CallInspector({
  call,
  defaultOpen = false,
}: {
  call: CallRecord;
  defaultOpen?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(defaultOpen);
  const requestHeaders = redactHeaders(call.headers);
  const responseText = pretty(call.responseBody);
  const requestText = pretty(call.body);
  const ok = call.status !== undefined && call.status >= 200 && call.status < 300;

  return (
    <div className="rounded-md border border-border">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
      >
        <ChevronDown
          className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")}
          aria-hidden
        />
        <span className="font-medium text-foreground">{t("dashboard.models.inspector.title")}</span>
        <span className="ml-auto flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
          {call.status !== undefined && (
            <span className={ok ? "text-foreground" : "text-destructive"}>
              {t("dashboard.models.inspector.status")} {call.status}
            </span>
          )}
          {call.latencyMs !== undefined && (
            <span>
              {t("dashboard.models.inspector.latency")} {call.latencyMs} ms
            </span>
          )}
        </span>
      </button>

      {open && (
        <div className="space-y-3 border-t border-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <CopyButton
              text={buildCurl(call)}
              label={t("dashboard.models.inspector.copyCurl")}
              copiedLabel={t("dashboard.models.inspector.copied")}
              failedLabel={t("docs.copy.failed")}
            />
            {responseText && (
              <CopyButton
                text={responseText}
                label={t("dashboard.models.inspector.copyResponse")}
                copiedLabel={t("dashboard.models.inspector.copied")}
                failedLabel={t("docs.copy.failed")}
              />
            )}
            <span className="text-xs text-muted-foreground">
              {t("dashboard.models.inspector.masked")}
            </span>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("dashboard.models.inspector.request")}
            </p>
            <code className="block break-all rounded bg-muted/50 px-2 py-1.5 text-xs">
              {call.method} {call.url}
            </code>
            <Block
              title={t("dashboard.models.inspector.headers")}
              value={JSON.stringify(requestHeaders, null, 2)}
              empty="{}"
            />
            <Block
              title={t("dashboard.models.inspector.body")}
              value={requestText}
              empty={t("dashboard.models.inspector.noBody")}
            />
          </div>

          {(call.status !== undefined || call.error) && (
            <div className="space-y-2 border-t border-border pt-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("dashboard.models.inspector.response")}
              </p>
              {call.error && (
                <pre className="whitespace-pre-wrap break-words rounded bg-destructive/10 p-2 text-xs text-destructive">
                  {call.error}
                </pre>
              )}
              {call.responseHeaders && Object.keys(call.responseHeaders).length > 0 && (
                <Block
                  title={t("dashboard.models.inspector.responseHeaders")}
                  value={JSON.stringify(call.responseHeaders, null, 2)}
                  empty="{}"
                />
              )}
              {responseText && (
                <Block
                  title={t("dashboard.models.inspector.responseBody")}
                  value={responseText}
                  empty=""
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
