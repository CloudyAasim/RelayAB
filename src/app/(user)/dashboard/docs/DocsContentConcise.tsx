"use client";

/**
 * The concise user documentation: only the URL, the key and one example per
 * chapter. Everything that explains edge cases stays in the full mode.
 */
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { MarkdownText } from "@/components/i18n/MarkdownText";
import { useT } from "@/components/i18n/I18nProvider";
import type { ProseUserDocId } from "@/lib/docs/sections";

export function DocsContentConcise({
  section,
  baseUrl,
  openaiBase,
  anthropicBase,
}: {
  section: ProseUserDocId;
  baseUrl: string;
  openaiBase: string;
  anthropicBase: string;
}) {
  const t = useT();

  if (section === "start") {
    return (
      <div className="space-y-3">
        <Card className="p-3 sm:p-4">
          <CardHeader title={t("docs.basics.title")} description={t("docs.basics.desc")} />
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>{t("docs.basics.line2")}</li>
            <li>{t("docs.basics.line3")}</li>
            <li>{t("docs.basics.line4")}</li>
          </ol>
          <p className="mt-3 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-muted-foreground">
            {t("docs.basics.warning")}
          </p>
        </Card>
        <Card className="p-3 sm:p-4">
          <CardHeader title={t("docs.url.title")} description={t("docs.url.desc")} />
          <div className="space-y-1 divide-y divide-border">
            <UrlRow label={t("docs.url.public")} value={baseUrl} />
            <UrlRow label={t("docs.url.openaiBase")} value={openaiBase} />
            <UrlRow label={t("docs.url.anthropicBase")} value={anthropicBase} />
          </div>
          <div className="mt-3">
            <Snippet
              label="curl"
              value={`curl ${openaiBase}/chat/completions \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"YOUR_MODEL_ID","messages":[{"role":"user","content":"Hello!"}]}'`}
            />
          </div>
        </Card>
      </div>
    );
  }

  if (section === "concepts") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader title={t("docs.concepts.title")} description={t("docs.concepts.desc")} />
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-md border border-border p-3">
            <h3 className="font-medium text-foreground">{t("docs.concepts.routingTitle")}</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {t("docs.concepts.routing")}
            </p>
          </div>
          <div className="rounded-md border border-border p-3">
            <h3 className="font-medium text-foreground">{t("docs.concepts.protocolsTitle")}</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {t("docs.concepts.protocols")}
            </p>
          </div>
          <div className="rounded-md border border-border p-3">
            <h3 className="font-medium text-foreground">{t("docs.concepts.billingTitle")}</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {t("docs.concepts.billing")}
            </p>
          </div>
          <div className="rounded-md border border-border p-3">
            <h3 className="font-medium text-foreground">{t("docs.concepts.securityTitle")}</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {t("docs.concepts.security")}
            </p>
          </div>
        </div>
      </Card>
    );
  }

  if (section === "search") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader title={t("docs.search.title")} description={t("docs.search.desc")} />
        <div className="space-y-3 text-sm">
          <p>{t("docs.search.line1")}</p>
          <Snippet label={t("docs.search.baseUrl")} value={`${openaiBase}/search`} />
          <Snippet
            label={t("docs.search.examplePost")}
            value={`curl ${openaiBase}/search \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"query": "智谱 bigmodel 图像生成 API 文档", "limit": 5}'`}
          />
          <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
            <MarkdownText text={t("docs.search.billing")} />
          </p>
          <p className="text-xs text-muted-foreground">{t("docs.search.note")}</p>
        </div>
      </Card>
    );
  }

  if (section === "protocols") {
    const endpoints = [
      {
        title: t("docs.openai.title"),
        base: openaiBase,
        path: "/chat/completions",
        header: "Authorization: Bearer sk-relay-…",
      },
      {
        title: t("docs.responses.title"),
        base: openaiBase,
        path: "/responses",
        header: "Authorization: Bearer sk-relay-…",
      },
      {
        title: t("docs.anthropic.title"),
        base: anthropicBase,
        path: "/v1/messages",
        header: "x-api-key: sk-relay-…",
      },
      {
        title: t("docs.gemini.title"),
        base: `${baseUrl}/v1beta`,
        path: "/models/{model}:generateContent",
        header: "x-goog-api-key: sk-relay-…",
      },
    ];
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader
          title={t("docs.concise.protocols.title")}
          description={t("docs.concise.protocols.desc")}
        />
        <div className="grid gap-2 sm:grid-cols-2">
          {endpoints.map((item) => (
            <div key={item.title} className="min-w-0 rounded-md border border-border p-3">
              <p className="text-sm font-medium text-foreground">{item.title}</p>
              <code className="mt-1 block break-all text-xs text-foreground">
                {item.base}
                {item.path}
              </code>
              <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                {item.header}
              </p>
            </div>
          ))}
        </div>
        <div className="mt-3">
          <Snippet
            label={t("docs.openai.example")}
            value={`curl ${openaiBase}/chat/completions \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "YOUR_MODEL_ID","messages": [{"role": "user", "content": "Hello!"}]}'`}
          />
        </div>
      </Card>
    );
  }

  if (section === "realtime") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader title={t("docs.realtime.title")} description={t("docs.realtime.desc")} />
        <div className="space-y-3 text-sm">
          <p>{t("docs.realtime.line1")}</p>
          <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
            {t("docs.realtime.enable")} {t("docs.realtime.defaultModel")}
          </p>
          <Snippet
            label={t("docs.realtime.url")}
            value={`${openaiBase.replace(/^http/, "ws")}/realtime?model=YOUR_MODEL_ID`}
          />
          <p className="text-xs text-muted-foreground">{t("docs.realtime.auth")}</p>
          <p className="text-xs text-muted-foreground">{t("docs.realtime.modePipeline")}</p>
          <Snippet
            label={t("docs.realtime.audioEventsLabel")}
            value={`{"type":"session.update","session":{"modalities":["audio","text"],"voice":"YOUR_VOICE"}}
{"type":"input_audio_buffer.append","audio":"<base64 pcm16>"}
{"type":"input_audio_buffer.commit"}`}
          />
          <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
            {t("docs.realtime.textOnly")} {t("docs.realtime.billing")}
          </p>
        </div>
      </Card>
    );
  }

  if (section === "models") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader title={t("docs.models.title")} description={t("docs.models.desc")} />
        <div className="space-y-3 text-sm">
          <p>{t("docs.models.line1")}</p>
          <p className="text-xs text-muted-foreground">{t("docs.models.line2")}</p>
          <Snippet
            label={t("docs.cli.example")}
            value={`curl -H "Authorization: Bearer $RELAYAB_KEY" ${openaiBase}/models`}
          />
        </div>
      </Card>
    );
  }

  if (section === "credits") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader title={t("docs.credits.title")} description={t("docs.credits.desc")} />
        <div className="space-y-3 text-sm">
          <p>{t("docs.credits.body")}</p>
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
        </div>
      </Card>
    );
  }

  if (section === "media") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader title={t("docs.media.title")} description={t("docs.media.desc")} />
        <div className="space-y-3 text-sm">
          <p>{t("docs.media.line1")}</p>
          <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            <li>{t("docs.media.image")}</li>
            <li>{t("docs.media.edit")}</li>
            <li>{t("docs.media.jobs")}</li>
            <li>{t("docs.media.video")}</li>
            <li>{t("docs.media.tts")}</li>
            <li>{t("docs.media.stt")}</li>
            <li>{t("docs.media.translate")}</li>
            <li>{t("docs.media.music")}</li>
            <li>{t("docs.media.voices")}</li>
          </ul>
          <Snippet
            label="curl"
            value={`curl ${openaiBase}/images/generations \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "image-01", "prompt": "a red apple", "n": 1, "size": "1024x1024"}'`}
          />
          <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
            {t("docs.media.billing")}
          </p>
        </div>
      </Card>
    );
  }

  if (section === "plans") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader title={t("docs.plans.title")} description={t("docs.plans.desc")} />
        <div className="space-y-3 text-sm">
          <p>{t("docs.plans.line1")}</p>
          <Snippet
            label={t("docs.plans.baseUrl")}
            value={`OpenAI: ${openaiBase}\nAnthropic: ${anthropicBase}`}
          />
          <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
            {t("docs.plans.auth")}
          </p>
          <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
            {t("docs.plans.billing")}
          </p>
        </div>
      </Card>
    );
  }

  if (section === "vectors") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader title={t("docs.vectors.title")} description={t("docs.vectors.desc")} />
        <div className="space-y-3 text-sm">
          <p>{t("docs.vectors.line1")}</p>
          <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            <li>{t("docs.vectors.embeddings")}</li>
            <li>{t("docs.vectors.rerank")}</li>
            <li>{t("docs.vectors.moderations")}</li>
          </ul>
          <Snippet
            label={t("docs.vectors.embeddings")}
            value={`curl ${openaiBase}/embeddings \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "text-embedding-3-small", "input": "一段文本"}'`}
          />
          <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
            {t("docs.vectors.billing")}
          </p>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-3 sm:p-4">
      <CardHeader title={t("docs.unknown.title")} description={t("docs.unknown.desc")} />
      <p className="font-mono text-xs text-muted-foreground">{section}</p>
    </Card>
  );
}

function Snippet({ label, value }: { label: string; value: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="min-w-0 truncate text-xs font-medium text-muted-foreground">{label}</div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              alert(t("docs.copy.failed"));
            }
          }}
        >
          {copied ? (
            <>
              <Check className="mr-1 h-3 w-3" />
              {t("docs.copy.copied")}
            </>
          ) : (
            <>
              <Copy className="mr-1 h-3 w-3" />
              {t("common.copy")}
            </>
          )}
        </Button>
      </div>
      <pre className="overflow-x-auto rounded-md border border-border bg-foreground/[0.03] px-2.5 py-2 font-mono text-xs leading-relaxed text-foreground">
        {value}
      </pre>
    </div>
  );
}

function UrlRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 px-1 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="select-all break-all font-mono text-xs text-foreground">{value}</div>
      </div>
      <CopyLine value={value} />
    </div>
  );
}

function CopyLine({ value }: { value: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      className="shrink-0"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          alert(t("docs.copy.failed"));
        }
      }}
    >
      {copied ? (
        <>
          <Check className="mr-1 h-3 w-3" />
          {t("docs.copy.copied")}
        </>
      ) : (
        <>
          <Copy className="mr-1 h-3 w-3" />
          {t("common.copy")}
        </>
      )}
    </Button>
  );
}
