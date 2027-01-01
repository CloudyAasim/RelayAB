"use client";

/**
 * The concise user documentation: the task, the real endpoint and one
 * copyable example. Extended notes remain in full mode.
 */
import Link from "next/link";
import { CopyButton } from "@/components/docs/CopyButton";
import { DocDetails, DocTask, DocWarning } from "@/components/docs/DocBlocks";
import { MarkdownText } from "@/components/i18n/MarkdownText";
import { useT } from "@/components/i18n/I18nProvider";
import type { ProseUserDocId } from "@/lib/docs/sections";
import type { DocProtocol } from "@/lib/docs/search";

function ProtocolPicker({
  baseUrl,
  openaiBase,
  anthropicBase,
  active,
  onProtocolChange,
}: {
  baseUrl: string;
  openaiBase: string;
  anthropicBase: string;
  active: DocProtocol;
  onProtocolChange: (protocol: DocProtocol) => void;
}) {
  const t = useT();
  const protocols: Array<{
    id: DocProtocol;
    label: string;
    shortLabel: string;
    baseLabel: string;
    endpoint: string;
    headerLabel: string;
    header: string;
    exampleLabel: string;
    example: string;
  }> = [
    {
      id: "openai",
      label: t("docs.openai.title"),
      shortLabel: "OpenAI",
      baseLabel: t("docs.openai.baseUrl"),
      endpoint: openaiBase,
      headerLabel: t("docs.openai.header"),
      header: "Authorization: Bearer $RELAYAB_KEY",
      exampleLabel: t("docs.openai.example"),
      example: `curl ${openaiBase}/chat/completions \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "YOUR_MODEL_ID","messages": [{"role": "user", "content": "Hello!"}]}'`,
    },
    {
      id: "responses",
      label: t("docs.responses.title"),
      shortLabel: "Responses",
      baseLabel: t("docs.responses.baseUrl"),
      endpoint: openaiBase,
      headerLabel: t("docs.responses.header"),
      header: "Authorization: Bearer $RELAYAB_KEY",
      exampleLabel: t("docs.responses.example"),
      example: `curl ${openaiBase}/responses \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "YOUR_MODEL_ID","input": "Hello!"}'`,
    },
    {
      id: "anthropic",
      label: t("docs.anthropic.title"),
      shortLabel: "Anthropic",
      baseLabel: t("docs.anthropic.baseUrl"),
      endpoint: anthropicBase,
      headerLabel: t("docs.anthropic.header"),
      header: "x-api-key: $RELAYAB_KEY",
      exampleLabel: t("docs.anthropic.example"),
      example: `curl ${anthropicBase}/v1/messages \\
  -H "x-api-key: $RELAYAB_KEY" \\
  -H "anthropic-version: 2023-06-01" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "YOUR_MODEL_ID","max_tokens": 1024,"messages": [{"role": "user", "content": "Hello!"}]}'`,
    },
    {
      id: "gemini",
      label: t("docs.gemini.title"),
      shortLabel: "Gemini",
      baseLabel: t("docs.gemini.endpoint"),
      endpoint: `${baseUrl}/v1beta/models/YOUR_MODEL_ID:generateContent`,
      headerLabel: t("docs.gemini.key"),
      header: "x-goog-api-key: $RELAYAB_KEY",
      exampleLabel: t("docs.gemini.example"),
      example: `curl -X POST "${baseUrl}/v1beta/models/YOUR_MODEL_ID:generateContent" \\
  -H "x-goog-api-key: $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"contents":[{"role":"user","parts":[{"text":"Hello!"}]}]}'`,
    },
  ];
  const selected = protocols.find((item) => item.id === active) ?? protocols[0];

  return (
    <div className="min-w-0 space-y-3">
      <div
        role="tablist"
        aria-label={t("docs.nav.protocols")}
        className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1 md:flex md:flex-wrap"
      >
        {protocols.map((item) => {
          const on = item.id === selected.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={on}
              aria-label={item.label}
              title={item.label}
              onClick={() => onProtocolChange(item.id)}
              className={
                on
                  ? "inline-flex min-w-0 items-center justify-center rounded px-2.5 py-1.5 text-center text-xs font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  : "inline-flex min-w-0 items-center justify-center rounded px-2.5 py-1.5 text-center text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              }
            >
              <span className="md:hidden">{item.shortLabel}</span>
              <span className="hidden md:inline">{item.label}</span>
            </button>
          );
        })}
      </div>
      <div role="tabpanel" className="min-w-0 space-y-3">
        <EndpointLine label={selected.baseLabel} value={selected.endpoint} />
        <EndpointLine label={selected.headerLabel} value={selected.header} />
        <Snippet label={selected.exampleLabel} value={selected.example} />
      </div>
    </div>
  );
}

export function DocsContentConcise({
  section,
  basePath,
  baseUrl,
  openaiBase,
  anthropicBase,
  protocol = "openai",
  onProtocolChange,
}: {
  section: ProseUserDocId;
  basePath: string;
  baseUrl: string;
  openaiBase: string;
  anthropicBase: string;
  protocol?: DocProtocol;
  onProtocolChange?: (protocol: DocProtocol) => void;
}) {
  const t = useT();

  if (section === "start") {
    return (
      <DocTask title={t("docs.nav.start")}>
        <div className="grid gap-2 sm:grid-cols-2">
          <EndpointLine label={t("docs.openai.baseUrl")} value={openaiBase} />
          <EndpointLine label={t("docs.openai.header")} value="Authorization: Bearer $RELAYAB_KEY" />
        </div>
        <Snippet
          label={t("docs.openai.example")}
          value={`curl ${openaiBase}/chat/completions \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "YOUR_MODEL_ID","messages": [{"role": "user", "content": "Hello!"}]}'`}
        />
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("docs.start.replace")}{" "}
          <Link
            href="/dashboard/keys"
            className="font-medium text-primary underline underline-offset-2 hover:text-primary/80"
          >
            {t("dashboard.createKey.button")}
          </Link>
          {" · "}
          <Link
            href={`${basePath}/models`}
            className="font-medium text-primary underline underline-offset-2 hover:text-primary/80"
          >
            {t("docs.start.browseModels")}
          </Link>
        </p>
        <DocWarning>{t("docs.basics.warning")}</DocWarning>
      </DocTask>
    );
  }

  if (section === "concepts") {
    return (
      <DocTask title={t("docs.nav.concepts")}>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="font-medium text-foreground">{t("docs.concepts.routingTitle")}</dt>
            <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {t("docs.concepts.routing")}
            </dd>
          </div>
          <div>
            <dt className="font-medium text-foreground">{t("docs.concepts.protocolsTitle")}</dt>
            <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {t("docs.concepts.protocols")}
            </dd>
          </div>
          <div>
            <dt className="font-medium text-foreground">{t("docs.concepts.billingTitle")}</dt>
            <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {t("docs.concepts.billing")}
            </dd>
          </div>
          <div>
            <dt className="font-medium text-foreground">{t("docs.concepts.securityTitle")}</dt>
            <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {t("docs.concepts.security")}
            </dd>
          </div>
        </dl>
      </DocTask>
    );
  }

  if (section === "search") {
    return (
      <DocTask title={t("docs.nav.search")}>
        <EndpointLine label={t("docs.search.baseUrl")} value={`${openaiBase}/search`} />
        <Snippet
          label={t("docs.search.examplePost")}
          value={`curl ${openaiBase}/search \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"query": "latest model release", "limit": 5}'`}
        />
        <p className="text-xs text-muted-foreground">
          <MarkdownText text={t("docs.search.billing")} />
        </p>
        <p className="text-xs text-muted-foreground">{t("docs.search.note")}</p>
      </DocTask>
    );
  }

  if (section === "protocols") {
    return (
      <DocTask title={t("docs.concise.protocols.title")}>
        <ProtocolPicker
          baseUrl={baseUrl}
          openaiBase={openaiBase}
          anthropicBase={anthropicBase}
          active={protocol}
          onProtocolChange={onProtocolChange ?? (() => {})}
        />
      </DocTask>
    );
  }

  if (section === "models") {
    return (
      <DocTask title={t("docs.nav.models")}>
        <p className="text-sm text-muted-foreground">{t("docs.models.line1")}</p>
        <Snippet
          label={t("docs.cli.example")}
          value={`curl -H "Authorization: Bearer $RELAYAB_KEY" ${openaiBase}/models`}
        />
      </DocTask>
    );
  }

  if (section === "credits") {
    return (
      <DocTask title={t("docs.nav.credits")}>
        <p className="text-sm text-muted-foreground">{t("docs.credits.body")}</p>
        <Snippet
          label={t("docs.credits.exampleLabel")}
          value={`curl ${openaiBase}/credits \\
  -H "Authorization: Bearer $RELAYAB_KEY"`}
        />
        <Snippet
          label={t("docs.credits.shapeLabel")}
          value={`{ "object": "credit_balance",
  "is_available": true,
  "unit": "credits",
  "scale": 1000,
  "limit": 500000,
  "used": 12345,
  "remaining": 487655 }`}
        />
      </DocTask>
    );
  }

  if (section === "media") {
    return (
      <DocTask title={t("docs.nav.media")}>
        <p className="text-sm text-muted-foreground">{t("docs.media.line1")}</p>
        <div className="grid gap-3 lg:grid-cols-2">
          <Snippet
            label={t("docs.media.image")}
            value={`curl ${openaiBase}/images/generations \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "image-01", "prompt": "a red apple", "n": 1, "size": "1024x1024"}'`}
          />
          <Snippet
            label={t("docs.media.video")}
            value={`curl ${openaiBase}/videos/generations \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "video-01", "prompt": "a wave"}'`}
          />
        </div>
        <DocDetails summary={t("docs.media.moreEndpoints")}>
          <ul className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
            {[
              "docs.media.edit",
              "docs.media.jobs",
              "docs.media.tts",
              "docs.media.stt",
              "docs.media.translate",
              "docs.media.music",
              "docs.media.voices",
            ].map((key) => (
              <li key={key} className="break-words">
                {t(key)}
              </li>
            ))}
          </ul>
        </DocDetails>
        <DocWarning>{t("docs.media.billing")}</DocWarning>
      </DocTask>
    );
  }

  if (section === "plans") {
    return (
      <DocTask title={t("docs.nav.plans")}>
        <p className="text-sm text-muted-foreground">{t("docs.plans.line1")}</p>
        <Snippet
          label={t("docs.plans.baseUrl")}
          value={`OpenAI: ${openaiBase}\nAnthropic: ${anthropicBase}`}
        />
        <p className="text-xs text-muted-foreground">{t("docs.plans.auth")}</p>
        <DocWarning>{t("docs.plans.billing")}</DocWarning>
      </DocTask>
    );
  }

  if (section === "vectors") {
    return (
      <DocTask title={t("docs.nav.vectors")}>
        <p className="text-sm text-muted-foreground">{t("docs.vectors.line1")}</p>
        <ul className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-3">
          {["docs.vectors.embeddings", "docs.vectors.rerank", "docs.vectors.moderations"].map(
            (key) => (
              <li key={key} className="break-words">
                {t(key)}
              </li>
            ),
          )}
        </ul>
        <Snippet
          label={t("docs.vectors.embeddings")}
          value={`curl ${openaiBase}/embeddings \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "text-embedding-3-small", "input": "one short paragraph"}'`}
        />
        <DocWarning>{t("docs.vectors.billing")}</DocWarning>
      </DocTask>
    );
  }

  return (
    <DocTask title={t("docs.unknown.title")}>
      <p className="text-sm text-muted-foreground">{t("docs.unknown.desc")}</p>
      <code className="block break-all font-mono text-xs text-muted-foreground">{section}</code>
    </DocTask>
  );
}

function EndpointLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-end gap-2">
      <div className="min-w-0 flex-1">
        <div className="text-xs text-muted-foreground">{label}</div>
        <code className="mt-0.5 block min-w-0 select-all break-all font-mono text-xs text-foreground">
          {value}
        </code>
      </div>
      <span className="shrink-0">
        <CopyLine value={value} />
      </span>
    </div>
  );
}

function Snippet({ label, value }: { label: string; value: string }) {
  const t = useT();
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="min-w-0 truncate text-xs font-medium text-foreground/80">{label}</div>
        <span className="shrink-0">
          <CopyButton
            value={value}
            label={t("common.copy")}
            copiedLabel={t("docs.copy.copied")}
            failedLabel={t("docs.copy.failed")}
            small
            iconClassName="mr-1 h-3 w-3"
          />
        </span>
      </div>
      <pre className="max-w-full overflow-x-auto overscroll-x-contain rounded-md border border-border bg-muted/60 px-2.5 py-2 font-mono text-xs leading-relaxed text-foreground">
        {value}
      </pre>
    </div>
  );
}

function CopyLine({ value }: { value: string }) {
  const t = useT();
  return (
    <CopyButton
      value={value}
      label={t("common.copy")}
      copiedLabel={t("docs.copy.copied")}
      failedLabel={t("docs.copy.failed")}
      small
      className="shrink-0"
      iconClassName="mr-1 h-3 w-3"
    />
  );
}
