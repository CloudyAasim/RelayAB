"use client";

import { Badge } from "@/components/ui/Badge";
import { useT } from "@/components/i18n/I18nProvider";
import type { ProbeFailure, ProbeResultData } from "./probe-client";

/**
 * What `/api/admin/plans/probe` answers, rendered as-is.
 *
 * The body is the vendor's own JSON — MiniMax's `/v1/token_plan/remains` is the
 * only thing that knows what quota is left — so nothing here picks fields out
 * of it. Parsing it would mean freezing one vendor's shape into the panel and
 * showing nothing for the next one.
 *
 * The one thing this component does interpret is `status: 0`: the relay's own
 * fetch threw, so there is no HTTP status and no body. It used to render that
 * as "查询失败" plus a red `fetch failed` plus "上游返回了空响应。" — three lines
 * that contradicted each other. Now it says once, in the reader's language,
 * that the upstream was not reachable, and keeps the transport's message as a
 * small diagnostic underneath.
 */
export type { ProbeResultData } from "./probe-client";

export function ProbeResult({ result }: { result: ProbeResultData }) {
  const t = useT();
  const unreachable = result.status === 0;
  const statusLabel = unreachable
    ? t("admin.plans.probe.unreachable")
    : `HTTP ${result.status}`;

  if (unreachable) {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="danger">{statusLabel}</Badge>
          <span className="text-muted-foreground">{result.latencyMs} ms</span>
          {result.path && <code className="text-xs text-muted-foreground">{result.path}</code>}
        </div>
        <p className="text-sm text-destructive break-words">
          {t("admin.plans.probe.unreachableHint")}
        </p>
        {result.errorDetail && (
          <p className="text-xs text-muted-foreground break-words">
            {t("admin.plans.probe.detail")}: <code>{result.errorDetail}</code>
          </p>
        )}
      </div>
    );
  }

  const body =
    result.body === undefined || result.body === null || result.body === ""
      ? t("admin.plans.probe.empty")
      : typeof result.body === "string"
        ? result.body
        : JSON.stringify(result.body, null, 2);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone={result.ok ? "success" : "danger"}>{statusLabel}</Badge>
        <span className="text-muted-foreground">{result.latencyMs} ms</span>
        {result.path && (
          <code className="text-xs text-muted-foreground">{result.path}</code>
        )}
      </div>
      <pre className="max-h-72 overflow-auto rounded-md border border-border bg-muted/40 p-3 text-xs whitespace-pre-wrap break-words">
        {body}
      </pre>
    </div>
  );
}

/**
 * A failure of the probe *request* — a validation problem, or the relay not
 * answering at all. Distinct from a vendor answer that says "no": that one has
 * an HTTP status and a body, and `ProbeResult` renders it.
 */
export function ProbeFailureText({ failure }: { failure: ProbeFailure }) {
  const t = useT();
  return (
    <div className="space-y-1">
      <p className="text-sm text-destructive break-words">{t(failure.messageKey)}</p>
      {failure.detail && (
        <p className="text-xs text-muted-foreground break-words">
          {t("admin.plans.probe.detail")}: {failure.detail}
        </p>
      )}
    </div>
  );
}
