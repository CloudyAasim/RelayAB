"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useT } from "@/components/i18n/I18nProvider";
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
  const [copied, setCopied] = useState(false);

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

  async function copy() {
    try {
      await navigator.clipboard.writeText(active.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable: the snippet stays selectable.
    }
  }

  return (
    <div className="overflow-hidden rounded-md border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/50 px-3 py-2">
        <div role="tablist" aria-label="Protocol" className="flex items-center gap-1">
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
                  "h-8 cursor-pointer rounded-sm px-2.5 font-mono text-xs transition-colors",
                  activeTab
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={copy}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-sm border border-border px-2.5 font-mono text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
          {copied ? t("docs.copy.copied") : t("common.copy")}
        </button>
      </div>
      <div className="flex items-center gap-2 border-b border-border px-4 py-3 font-mono text-xs text-muted-foreground">
        <span className="inline-block h-2 w-2 rounded-full bg-primary" aria-hidden />
        <span className="truncate text-foreground">{active.path}</span>
      </div>
      <pre className="overflow-x-auto px-4 py-5 font-mono text-xs leading-relaxed text-foreground sm:text-[13px]">
        <code>{active.code}</code>
      </pre>
    </div>
  );
}
