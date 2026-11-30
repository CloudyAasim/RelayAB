"use client";

import { Badge } from "@/components/ui/Badge";
import { useT } from "@/components/i18n/I18nProvider";

/**
 * What `/api/admin/plans/probe` answers, rendered as-is.
 *
 * The body is the vendor's own JSON — MiniMax's `/v1/token_plan/remains` is the
 * only thing that knows what quota is left — so nothing here picks fields out
 * of it. Parsing it would mean freezing one vendor's shape into the panel and
 * showing nothing for the next one.
 */
export interface ProbeResultData {
  ok: boolean;
  status: number;
  latencyMs: number;
  path?: string;
  body?: unknown;
  error?: string;
}

export function ProbeResult({ result }: { result: ProbeResultData }) {
  const t = useT();
  // `status: 0` is the probe route's "the fetch itself threw" — there is no
  // HTTP status to show, only the message.
  const statusLabel = result.status > 0 ? `HTTP ${result.status}` : t("admin.plans.probe.failed");
  const body =
    result.body === undefined || result.body === null || result.body === ""
      ? t("admin.plans.probe.empty")
      : typeof result.body === "string"
        ? result.body
        : JSON.stringify(result.body, null, 2);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone={result.ok ? "success" : "neutral"}>{statusLabel}</Badge>
        <span className="text-muted-foreground">{result.latencyMs} ms</span>
        {result.path && (
          <code className="text-xs text-muted-foreground">{result.path}</code>
        )}
      </div>
      {result.error && (
        <p className="text-sm text-destructive break-words">{result.error}</p>
      )}
      <pre className="max-h-72 overflow-auto rounded-md border border-border bg-muted/40 p-3 text-xs whitespace-pre-wrap break-words">
        {body}
      </pre>
    </div>
  );
}