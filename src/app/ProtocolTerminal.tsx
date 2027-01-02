"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { useT } from "@/components/i18n/I18nProvider";
import { CopyFeedback } from "@/components/docs/CopyFeedback";
import { useCopyFeedback } from "@/components/docs/use-copy-feedback";
import { cn } from "@/lib/utils";

type Protocol = "openai" | "anthropic" | "gemini";

const TABS: Array<{ id: Protocol; label: string }> = [
  { id: "openai", label: "OpenAI" },
  { id: "anthropic", label: "Anthropic" },
  { id: "gemini", label: "Gemini" },
];

export function ProtocolTerminal({ origin, openaiBase }: { origin: string; openaiBase: string }) {
  const t = useT();
  const [tab, setTab] = useState<Protocol>("openai");
  const { status, copy, reset } = useCopyFeedback();
  const copied = status === "copied";
  const failed = status === "failed";

  useEffect(() => {
    reset();
  }, [tab, reset]);

  const base = origin || "https://your-gateway";
  const snippets: Record<Protocol, { path: string; code: string }> = {
    openai: {
      path: "POST /v1/chat/completions",
      code: `curl ${openaiBase || `${base}/v1`}/chat/completions \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"YOUR_MODEL_ID","messages":[{"role":"user","content":"Hello"}]}'`,
    },
    anthropic: {
      path: "POST /anthropic/v1/messages",
      code: `curl ${base}/anthropic/v1/messages \\
  -H "x-api-key: $RELAYAB_KEY" \\
  -H "anthropic-version: 2023-06-01" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"YOUR_MODEL_ID","max_tokens":512,"messages":[{"role":"user","content":"Hello"}]}'`,
    },
    gemini: {
      path: "POST /v1beta/models/{model}:generateContent",
      code: `curl ${base}/v1beta/models/YOUR_MODEL_ID:generateContent \\
  -H "x-goog-api-key: $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"contents":[{"role":"user","parts":[{"text":"Hello"}]}]}'`,
    },
  };
  const active = snippets[tab];
  const [method = "POST", ...pathParts] = active.path.split(" ");
  const routePath = pathParts.join(" ");

  return (
    <div className="max-w-full overflow-hidden rounded-lg border border-border bg-card shadow-paper">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/50 px-3 py-2">
        <div
          role="tablist"
          aria-label="Protocol"
          className="flex min-w-0 max-w-full items-center gap-1 overflow-x-auto rounded-md bg-muted p-1"
        >
          {TABS.map((item) => {
            const activeTab = item.id === tab;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={activeTab}
                onClick={() => setTab(item.id)}
                className={cn(
                  "h-11 shrink-0 cursor-pointer rounded px-2.5 font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:h-8",
                  activeTab
                    ? "bg-card font-medium text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => void copy(active.code)}
          aria-busy={status === "copying" || undefined}
          className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm border border-border px-2.5 font-mono text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8"
        >
          {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
          {copied ? t("docs.copy.copied") : t("common.copy")}
        </button>
      </div>
      {failed && (
        <CopyFeedback message={t("docs.copy.failed")} className="border-b border-border px-4 py-2" />
      )}
      <div className="flex min-w-0 items-center gap-2.5 border-b border-border px-4 py-3 font-mono text-xs">
        <span className="shrink-0 rounded-sm bg-primary/10 px-1.5 py-0.5 font-semibold text-primary">
          {method}
        </span>
        <span className="min-w-0 break-all text-foreground">{routePath}</span>
      </div>
      <pre className="max-w-full overflow-x-auto overscroll-x-contain bg-muted/30 px-4 py-4 font-mono text-xs leading-relaxed text-foreground sm:px-5 sm:py-5 sm:text-[13px]">
        <code>{active.code}</code>
      </pre>
      <p className="border-t border-border px-4 py-2.5 text-xs leading-relaxed text-muted-foreground sm:px-5">
        {t("welcome.terminalHint")}
      </p>
    </div>
  );
}
