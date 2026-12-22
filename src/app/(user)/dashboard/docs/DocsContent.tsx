"use client";

import { useState } from "react";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { MarkdownText } from "@/components/i18n/MarkdownText";
import type { ProseUserDocId } from "@/lib/docs/sections";
import type { DocsMode } from "@/lib/docs/mode";
import { DocsContentConcise } from "./DocsContentConcise";
import {
  Link2,
  Server,
  Code2,
  Terminal,
  Copy,
  Check,
  Sparkles,
  Image as ImageIcon,
  Coins,
  Search,
  Layers,
  Radio,
  Package,
} from "lucide-react";

interface Props {
  /**
   * Narrower than `UserDocId` on purpose: this component's last `return` is the
   * media chapter, so a type that let `catalog` or `notes` through would render
   * media prose under the wrong heading rather than fail to compile.
   */
  section: ProseUserDocId;
  mode?: DocsMode;
  baseUrl: string;
  openaiBase: string;
  anthropicBase: string;
  /**
   * The Responses chapter used to carry its own base, and it was the same
   * string. Both OpenAI-shaped endpoints live under one `/v1`, so a second prop
   * was a second place to change an address and a second thing for a reader to
   * compare and find identical — which is true, and reads as a mistake. The
   * chapters now say outright that they share one base and one header.
   */
}

/** One page of the integration docs. The shell handles navigation. */
export function DocsContent({
  section,
  mode = "concise",
  baseUrl,
  openaiBase,
  anthropicBase,
}: Props) {
  const t = useT();

  if (mode === "concise") {
    return (
      <DocsContentConcise
        section={section}
        baseUrl={baseUrl}
        openaiBase={openaiBase}
        anthropicBase={anthropicBase}
      />
    );
  }

  if (section === "start") {
    return (
      <div className="space-y-3">
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={t("docs.basics.title")}
            description={t("docs.basics.desc")}
          />
          <div className="space-y-2 text-xs text-foreground/90 sm:space-y-3 sm:text-sm">
            <p>{t("docs.basics.line1")}</p>
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>{t("docs.basics.line2")}</li>
              <li>{t("docs.basics.line3")}</li>
              <li>{t("docs.basics.line4")}</li>
            </ol>
            <div className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning-foreground dark:text-warning">
              {t("docs.basics.warning")}
            </div>
          </div>
        </Card>
      <Card className="p-3 sm:p-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-muted-foreground" />
              {t("docs.url.title")}
            </span>
          }
          description={t("docs.url.desc")}
        />
        <div className="space-y-1 divide-y divide-border">
          <UrlRow label={t("docs.url.public")} value={baseUrl} />
          <UrlRow label={t("docs.url.openaiBase")} value={openaiBase} />
          <UrlRow label={t("docs.url.anthropicBase")} value={anthropicBase} />
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        <Card className="p-3 sm:p-4">
          <CardHeader title={t("docs.python.title")} description={t("docs.python.desc")} />
          <CodeBlock
            label={t("docs.python.openai")}
            value={`from openai import OpenAI
client = OpenAI(api_key="sk-relay-xxxx...", base_url="${openaiBase}")
resp = client.chat.completions.create(model="YOUR_MODEL_ID", messages=[{"role": "user", "content": "Hello!"}])
print(resp.choices[0].message.content)`}
          />
        </Card>
        <Card className="p-3 sm:p-4">
          <CardHeader title={t("docs.node.title")} description={t("docs.node.desc")} />
          <CodeBlock
            label={t("docs.node.openai")}
            value={`import OpenAI from "openai";
const client = new OpenAI({ apiKey: process.env.RELAYAB_KEY, baseURL: "${openaiBase}" });
const resp = await client.chat.completions.create({ model: "YOUR_MODEL_ID", messages: [{ role: "user", content: "Hello!" }] });
console.log(resp.choices[0].message.content);`}
          />
        </Card>
      </div>
      </div>
    );
  }

  if (section === "concepts") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader
          title={t("docs.concepts.title")}
          description={t("docs.concepts.desc")}
        />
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
      <div className="space-y-3">
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Search className="h-4 w-4 text-muted-foreground" />
                {t("docs.search.title")}
              </span>
            }
            description={t("docs.search.desc")}
          />
          <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
            <p>{t("docs.search.line1")}</p>
            <p className="text-xs text-muted-foreground">{t("docs.search.sharesBase")}</p>
            <CodeBlock label={t("docs.search.baseUrl")} value={`${openaiBase}/search`} />
            <p className="text-xs text-muted-foreground">{t("docs.search.aliasDesc")}</p>
            <CodeBlock
              label={t("docs.search.header")}
              value="Authorization: Bearer sk-relay-xxxx..."
            />
            <CodeBlock
              label={t("docs.search.examplePost")}
              value={`curl ${openaiBase}/search \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"query": "智谱 bigmodel 图像生成 API 文档", "limit": 5}'`}
            />
            <CodeBlock
              label={t("docs.search.exampleGet")}
              value={`curl "${openaiBase}/search?q=智谱%20bigmodel%20图像生成%20API%20文档&limit=5" \\
  -H "Authorization: Bearer $RELAYAB_KEY"`}
            />

            <h3 className="text-sm font-semibold">{t("docs.search.requestTitle")}</h3>
            <CodeBlock
              label={t("docs.search.requestBody")}
              value={`{ "query": "智谱 bigmodel 图像生成 API 文档", "limit": 5, "service": "searxng" }`}
            />
            <p className="text-xs text-muted-foreground">{t("docs.search.requestHint")}</p>
            <p className="text-xs text-muted-foreground">{t("docs.search.countHint")}</p>
            <p className="text-xs text-muted-foreground">
              {t("docs.search.needContentHint")}
            </p>
            <p className="text-xs text-muted-foreground">
              <MarkdownText text={t("docs.search.serviceHint")} />
            </p>

            <h3 className="text-sm font-semibold">{t("docs.search.responseTitle")}</h3>
            <CodeBlock
              label={t("docs.search.responseBody")}
              value={`{
  "object": "search",
  "query": "智谱 bigmodel 图像生成 API 文档",
  "provider": "searxng",
  "service": "searxng",
  "results": [
    {
      "title": "图像生成API - 平台介绍- 智谱",
      "url": "https://docs.bigmodel.cn/api-reference/模型-api/图像生成",
      "snippet": "使用GLM-Image 系列模型从文本提示生成高质量图像……"
    }
  ],
  "credits": 1
}`}
            />
            <p className="text-xs text-muted-foreground">{t("docs.search.responseHint")}</p>
            <p className="text-xs text-muted-foreground">
              <MarkdownText text={t("docs.search.fieldsDesc")} />
            </p>
            <CodeBlock
              label={t("docs.search.balanceHeader")}
              value={`x-ratelimit-limit: 20000000
x-ratelimit-remaining: 13491546
x-ratelimit-unit: credits`}
            />
            <p className="text-xs text-muted-foreground">{t("docs.search.balanceHint")}</p>

            <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
              <MarkdownText text={t("docs.search.billing")} />
            </p>
            <p className="text-xs text-muted-foreground">{t("docs.search.emptyFree")}</p>
            <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
              {t("docs.search.note")}
            </p>
            <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
              <MarkdownText text={t("docs.search.assistant")} />
            </p>
            {/*
              The rule that will bite a user who configures their own service
              on a private network, and it belongs where the choice is
              described — not only in the error they get later.
            */}
            <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
              <MarkdownText text={t("docs.search.ownServiceNote")} />
            </p>
          </div>
        </Card>

        {/*
          The catalogue of search services, in its own card.

          It is a public endpoint like the others, and the guard that checks
          the public surface is written down in both languages — so it has to
          be here, and not only in the repository's own API reference.
        */}
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Search className="h-4 w-4 text-muted-foreground" />
                {t("docs.search.servicesTitle")}
              </span>
            }
            description={t("docs.search.servicesDesc")}
          />
          <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
            <CodeBlock
              label={t("docs.search.servicesExample")}
              value={`curl ${openaiBase}/search/services \\
  -H "Authorization: Bearer $RELAYAB_KEY"`}
            />
            <CodeBlock
              label={t("docs.search.servicesResponse")}
              value={`{
  "object": "list",
  "data": [
    {
      "id": "searxng",
      "object": "search_service",
      "name": "自建 SearXNG",
      "kind": "searxng"
    }
  ]
}`}
            />
            <p className="text-xs text-muted-foreground">
              <MarkdownText text={t("docs.search.servicesHint")} />
            </p>
          </div>
        </Card>

        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Search className="h-4 w-4 text-muted-foreground" />
                {t("docs.fetch.title")}
              </span>
            }
            description={t("docs.fetch.desc")}
          />
          <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
            <p className="text-xs text-muted-foreground">{t("docs.fetch.aliasDesc")}</p>
            <CodeBlock
              label={t("docs.fetch.requestTitle")}
              value={`{ "url": "https://docs.bigmodel.cn/api-reference/模型-api/图像生成" }`}
            />
            <p className="text-xs text-muted-foreground">{t("docs.fetch.requestHint")}</p>
            <h3 className="text-sm font-semibold">{t("docs.fetch.responseTitle")}</h3>
            <CodeBlock
              label={t("docs.fetch.responseTitle")}
              value={`{
  "url": "https://docs.bigmodel.cn/api-reference/模型-api/图像生成",
  "finalUrl": "https://docs.bigmodel.cn/api-reference/模型-api/图像生成",
  "title": "图像生成API - 平台介绍 - 智谱",
  "content": "# 图像生成 API\\n\\n请求体字段 …",
  "truncated": false
}`}
            />
            <p className="text-xs text-muted-foreground">{t("docs.fetch.responseHint")}</p>
            <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
              {t("docs.fetch.billing")}
            </p>
            <p className="text-xs text-muted-foreground">{t("docs.fetch.note")}</p>
          </div>
        </Card>

        {/*
          The hosted search, in its own card.

          It is a third way in — not the search endpoint and not the fetch one,
          but a chat request that asks the model to search — so it is written
          down where a client author looking for "how do I make the model look
          things up" will find it.
        */}
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-muted-foreground" />
                {t("docs.search.hostedTitle")}
              </span>
            }
            description={t("docs.search.hostedDesc")}
          />
          <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
            <CodeBlock
              label={t("docs.search.requestTitle")}
              value={`curl ${openaiBase}/chat/completions \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "你的模型",
    "messages": [{"role": "user", "content": "今天的新闻有什么？"}],
    "web_search_options": {"search_context_size": "medium"}
  }'`}
            />
            <p className="text-xs text-muted-foreground">
              <MarkdownText text={t("docs.search.hostedNote")} />
            </p>
          </div>
        </Card>

        <Card className="p-3 sm:p-4">
          <CardHeader
            title={t("docs.search.errorsTitle")}
            description={t("docs.search.errorsBody")}
          />
          <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
            <CodeBlock
              label={t("docs.search.errorsShape")}
              value={`{ "error": {
  "message": "积分 balance exhausted for this account",
  "type": "insufficient_quota",
  "code": "quota_exceeded_credits"
} }`}
            />
            <p className="text-xs text-muted-foreground">{t("docs.search.errorsTypeHint")}</p>
            <p className="text-xs text-amber-600 dark:text-amber-400">
              {t("docs.search.errorsQuotaTip")}
            </p>
          </div>
        </Card>
      </div>
    );
  }

  if (section === "protocols") {
    return (
      <div className="space-y-3">
      <Card className="p-3 sm:p-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Server className="h-4 w-4 text-muted-foreground" />
              {t("docs.openai.title")}
            </span>
          }
          description={t("docs.openai.desc")}
        />
        <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
          <p>{t("docs.openai.line1")}</p>
          <p className="text-xs text-muted-foreground">{t("docs.openai.sharesBase")}</p>
          <CodeBlock label={t("docs.openai.baseUrl")} value={openaiBase} />
          <CodeBlock
            label={t("docs.openai.header")}
            value="Authorization: Bearer sk-relay-xxxx..."
          />
          <CodeBlock
            label={t("docs.openai.example")}
            value={`curl ${openaiBase}/chat/completions \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "YOUR_MODEL_ID","messages": [{"role": "user", "content": "Hello!"}]}'`}
          />
          <p className="text-xs text-muted-foreground">
            {t("docs.openai.modelListHint", { baseUrl: openaiBase })}
          </p>
          {/* A vendor that only speaks Anthropic is reachable here too, and a
              reader who was told "OpenAI-compatible" would not expect it. */}
          <p className="text-xs text-muted-foreground">{t("docs.openai.anyVendor")}</p>
        </div>

        <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
          <h3 className="text-sm font-semibold">{t("docs.openai.errors.title")}</h3>
          <p>{t("docs.openai.errors.body")}</p>
          <CodeBlock
            label={t("docs.openai.errors.shapeLabel")}
            value={`{ "error": {
  "message": "积分 balance exhausted for this account",
  "type": "insufficient_quota",
  "code": "quota_exceeded_credits"
} }`}
          />
          <p className="text-xs text-muted-foreground">
            <MarkdownText text={t("docs.openai.errors.typeHint")} />
          </p>
          <p className="text-xs text-amber-600 dark:text-amber-400">
            <MarkdownText text={t("docs.openai.errors.quotaTip")} />
          </p>
          <p className="text-xs text-muted-foreground">{t("docs.openai.errors.balanceHint")}</p>
        </div>
      </Card>

      <Card className="p-3 sm:p-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Code2 className="h-4 w-4 text-muted-foreground" />
              {t("docs.anthropic.title")}
            </span>
          }
          description={t("docs.anthropic.desc")}
        />
        <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
          <p>{t("docs.anthropic.line1")}</p>
          <p className="text-xs text-muted-foreground">{t("docs.anthropic.anyVendor")}</p>
          <p className="text-xs text-muted-foreground">
            {t("docs.anthropic.baseUrl.official")}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("docs.anthropic.baseUrl.aiSdk")}
          </p>
          <CodeBlock label={t("docs.anthropic.baseUrl")} value={anthropicBase} />
          <CodeBlock
            label={t("docs.anthropic.header")}
            value="x-api-key: sk-relay-xxxx..."
          />
          <p className="text-xs text-amber-600 dark:text-amber-400">
            {t("docs.anthropic.baseUrl.tip")}
          </p>
          <CodeBlock
            label={t("docs.anthropic.example")}
            value={`curl ${anthropicBase}/v1/messages \\
  -H "x-api-key: $RELAYAB_KEY" \\
  -H "anthropic-version: 2023-06-01" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "YOUR_MODEL_ID","max_tokens": 1024,"messages": [{"role": "user", "content": "Hello!"}]}'`}
          />
          <p className="text-xs text-muted-foreground">{t("docs.anthropic.sdkHint")}</p>
          <CodeBlock
            label={t("docs.anthropic.sdk")}
            value={`import Anthropic from "@anthropic-ai/sdk";
const client = new Anthropic({ apiKey: process.env.RELAYAB_KEY, baseURL: "${anthropicBase}" });
const msg = await client.messages.create({ model: "YOUR_MODEL_ID", max_tokens: 1024, messages: [{ role: "user", content: "Hello!" }] });
console.log(msg.content);`}
          />
          {/*
            The model list on the Anthropic surface. It is a real endpoint, and
            it was missing from this chapter entirely — and a missing endpoint
            in a document is not a missing feature: the route has always been
            there. What the gap cost was diagnosability. A client that loads
            its model list before it talks (ONLYOFFICE's built-in Anthropic
            provider, the Anthropic SDK's `models.list()`) fails with "cannot
            load models" while the chat endpoint works perfectly, and the one
            place that says otherwise is the document.
          */}
          <h3 className="text-sm font-semibold">{t("docs.anthropic.modelsTitle")}</h3>
          <p className="text-xs text-muted-foreground">{t("docs.anthropic.modelsDesc")}</p>
          <CodeBlock
            label={t("docs.anthropic.modelsExample")}
            value={`curl ${anthropicBase}/v1/models \\
  -H "x-api-key: $RELAYAB_KEY"`}
          />
          <CodeBlock
            label={t("docs.anthropic.modelsResponse")}
            value={`{ "data": [
  { "type": "model", "id": "YOUR_MODEL_ID", "display_name": "YOUR_MODEL_ID", "created_at": "2026-01-01T00:00:00.000Z" }
], "has_more": false, "first_id": "YOUR_MODEL_ID", "last_id": "YOUR_MODEL_ID" }`}
          />
        </div>
      </Card>

      <Card className="p-3 sm:p-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-muted-foreground" />
              {t("docs.gemini.title")}
            </span>
          }
          description={t("docs.gemini.desc")}
        />
        <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
          <p>{t("docs.gemini.line1")}</p>
          {/* The path template is code, not prose: `{model}` here is the URL
              parameter, and it is written as a literal so the reader sees the
              shape the endpoint really has. */}
          <CodeBlock
            label={t("docs.gemini.endpoint")}
            value={`POST /v1beta/models/{model}:generateContent
POST /v1beta/models/{model}:streamGenerateContent`}
          />
          <CodeBlock
            label={t("docs.gemini.key")}
            value={t("docs.gemini.keyValue")}
          />
          <CodeBlock
            label={t("docs.gemini.example")}
            value={`curl -X POST "${baseUrl}/v1beta/models/YOUR_MODEL_ID:generateContent" \\
  -H "x-goog-api-key: $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"contents":[{"role":"user","parts":[{"text":"Hello!"}]}]}'`}
          />
          <p className="text-xs text-muted-foreground">{t("docs.gemini.streaming")}</p>
          <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
            <MarkdownText text={t("docs.gemini.limits")} />
          </p>
          <p className="text-xs text-muted-foreground">{t("docs.gemini.anyVendor")}</p>
          {/*
            The model list. A Gemini client asks for it before it talks, and
            without it the client stops at "cannot load models" while the chat
            endpoint is working fine — the same hole the Anthropic surface had
            until it got GET /anthropic/v1/models.
          */}
          <h3 className="text-sm font-semibold">{t("docs.gemini.modelsTitle")}</h3>
          <p className="text-xs text-muted-foreground">{t("docs.gemini.modelsDesc")}</p>
          <CodeBlock
            label={t("docs.gemini.modelsExample")}
            value={`curl ${baseUrl}/v1beta/models \\
  -H "x-goog-api-key: $RELAYAB_KEY"`}
          />
          <CodeBlock
            label={t("docs.gemini.modelsResponse")}
            value={`{ "models": [
  { "name": "models/YOUR_MODEL_ID", "displayName": "YOUR_MODEL_ID",
    "inputTokenLimit": 200000, "outputTokenLimit": 64000,
    "supportedGenerationMethods": ["generateContent", "streamGenerateContent"] }
] }`}
          />
        </div>
      </Card>

      <Card className="p-3 sm:p-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-muted-foreground" />
              {t("docs.responses.title")}
            </span>
          }
          description={t("docs.responses.desc")}
        />
        <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
          <p>{t("docs.responses.line1")}</p>
          {/*
            The base and the header are not repeated here. They are the ones on
            the OpenAI chapter, verbatim, and the reason is worth stating rather
            than showing twice: both endpoints are served under one `/v1` and
            authenticated the same way. Two identical code blocks in two
            chapters reads as a copy-paste slip; one shared sentence reads as
            what it is.
          */}
          <p className="text-xs text-muted-foreground">{t("docs.responses.sameAsOpenai")}</p>
          <CodeBlock
            label={t("docs.responses.example")}
            value={`curl ${openaiBase}/responses \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "YOUR_MODEL_ID","input": "Hello!"}'`}
          />
          <p className="text-xs text-muted-foreground">{t("docs.responses.alias")}</p>
        </div>
      </Card>
      </div>
    );
  }

  if (section === "credits") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Coins className="h-4 w-4 text-muted-foreground" />
              {t("docs.credits.title")}
            </span>
          }
          description={t("docs.credits.desc")}
        />
        <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
          <p>{t("docs.credits.body")}</p>
          <CodeBlock
            label={t("docs.credits.exampleLabel")}
            value={`curl ${openaiBase}/credits \\
  -H "Authorization: Bearer $RELAYAB_KEY"`}
          />
          <CodeBlock
            label={t("docs.credits.shapeLabel")}
            value={`{ "object": "credit_balance",
  "is_available": true,
  "unit": "credits",
  "scale": 1000,
  "limit": 500000,
  "used": 12345,
  "remaining": 487655 }`}
          />
          <p className="text-xs text-muted-foreground">
            <MarkdownText text={t("docs.credits.availHint")} />
          </p>
          <p className="text-xs text-muted-foreground">{t("docs.credits.snapshotHint")}</p>

          <h3 className="pt-2 text-sm font-semibold">{t("docs.credits.ccswitchTitle")}</h3>
          <p className="text-xs text-muted-foreground">{t("docs.credits.ccswitchNote")}</p>
          <CodeBlock
            label={t("docs.credits.ccswitchShapeLabel")}
            value={`({
  request: {
    url: "{{baseUrl}}/v1/credits",
    method: "GET",
    headers: { "Authorization": "Bearer {{apiKey}}" }
  },
  extractor: function(response) {
    var scale = response.unit === "credits" && typeof response.scale === "number" ? response.scale : 1;
    var has = typeof response.remaining === "number";
    return {
      isValid: has,
      remaining: has ? response.remaining / scale : null,
      unit: response.unit || "credits"
    };
  }
})`}
          />
          <p className="text-xs text-muted-foreground">
            <MarkdownText text={t("docs.credits.ccswitchIsValid")} />
          </p>
          <p className="text-xs text-muted-foreground">
            <MarkdownText text={t("docs.credits.ccswitchScale")} />
          </p>
          <p className="text-xs text-muted-foreground">
            <MarkdownText text={t("docs.credits.ccswitchBaseUrl")} />
          </p>

          <h3 className="pt-2 text-sm font-semibold">{t("docs.credits.headersTitle")}</h3>
          <p className="text-xs text-muted-foreground">{t("docs.credits.headersHint")}</p>
          <CodeBlock
            label={t("docs.credits.headersLabel")}
            value={`x-ratelimit-limit: 500000      # 额度池上限；0 表示尚未分配，不是「余额为 0」
x-ratelimit-remaining: 487655  # 剩余，下限为 0，不会出现负数
x-ratelimit-unit: credits      # 单位；账号按 token 计量时这里就是 tokens`}
          />
          <p className="text-xs text-muted-foreground">
            <MarkdownText text={t("docs.credits.headersVsEndpoint")} />
          </p>
        </div>
      </Card>
    );
  }

  if (section === "realtime") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-muted-foreground" />
              {t("docs.realtime.title")}
            </span>
          }
          description={t("docs.realtime.desc")}
        />
        <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
          <p>{t("docs.realtime.line1")}</p>
          <p className="text-sm font-medium">{t("docs.realtime.enableTitle")}</p>
          <p className="text-xs text-muted-foreground">{t("docs.realtime.enable")}</p>
          <p className="text-sm font-medium">{t("docs.realtime.defaultModelTitle")}</p>
          <p className="text-xs text-muted-foreground">{t("docs.realtime.defaultModel")}</p>
          <CodeBlock
            label={t("docs.realtime.url")}
            value={`${openaiBase.replace(/^http/, "ws")}/realtime?model=YOUR_MODEL_ID`}
          />
          <p className="text-xs text-muted-foreground">{t("docs.realtime.auth")}</p>
          <p className="text-sm font-medium">{t("docs.realtime.modesTitle")}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-md border border-border p-3">
              <p className="font-medium text-foreground">{t("docs.realtime.modePassthroughTitle")}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {t("docs.realtime.modePassthrough")}
              </p>
            </div>
            <div className="rounded-md border border-border p-3">
              <p className="font-medium text-foreground">{t("docs.realtime.modePipelineTitle")}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {t("docs.realtime.modePipeline")}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{t("docs.realtime.pipelineHint")}</p>
            </div>
          </div>
          <p className="text-sm font-medium">{t("docs.realtime.audioTitle")}</p>
          <p className="text-xs text-muted-foreground">{t("docs.realtime.audioSession")}</p>
          <CodeBlock
            label={t("docs.realtime.audioEventsLabel")}
            value={`{"type":"session.update","session":{"modalities":["audio","text"],"voice":"YOUR_VOICE"}}
{"type":"input_audio_buffer.append","audio":"<base64 pcm16>"}
{"type":"input_audio_buffer.commit"}
{"type":"response.create"}`}
          />
          <p className="text-sm font-medium">{t("docs.realtime.eventsTitle")}</p>
          <p className="text-xs text-muted-foreground">{t("docs.realtime.events")}</p>
          <CodeBlock
            label={t("docs.realtime.eventsTitle")}
            value={`{"type":"session.update","session":{"modalities":["text"]}}
{"type":"conversation.item.create","item":{"type":"message","role":"user","content":[{"type":"input_text","text":"Hello"}]}}
{"type":"response.create"}`}
          />
          <p className="text-sm font-medium">{t("docs.realtime.answersTitle")}</p>
          <p className="text-xs text-muted-foreground">{t("docs.realtime.answers")}</p>
          <CodeBlock
            label={t("docs.realtime.answersTitle")}
            value={`{"type":"response.output_text.delta","delta":"Hi"}
{"type":"response.audio.delta","delta":"<base64 pcm16>"}
{"type":"response.done","response":{"usage":{"input_tokens":11,"output_tokens":22,"total_tokens":33}}}`}
          />
          <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
            {t("docs.realtime.textOnly")}
          </p>
          <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
            {t("docs.realtime.notHttp")}
          </p>
          <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
            {t("docs.realtime.billing")}
          </p>
          <p className="text-xs text-muted-foreground">{t("docs.realtime.testHint")}</p>
        </div>
      </Card>
    );
  }

  if (section === "models") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-muted-foreground" />
              {t("docs.models.title")}
            </span>
          }
          description={t("docs.models.desc")}
        />
        <div className="space-y-2 text-xs text-foreground/90 sm:space-y-3 sm:text-sm">
          <p>{t("docs.models.line1")}</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>{t("docs.models.line2")}</li>
            <li>{t("docs.models.line3")}</li>
          </ul>
          <CodeBlock
            label={t("docs.cli.example")}
            value={`curl -H "Authorization: Bearer $RELAYAB_KEY" ${openaiBase}/models`}
          />
        </div>
        {/*
          Where a model's parameters come from, and — the part a reader gets
          wrong — that the thinking levels are declared rather than detected.
          A deployment that lists none is not missing them; nobody has said what
          they are.
        */}
        <div className="mt-4 space-y-1 border-t border-border pt-3">
          <h4 className="text-sm font-medium">{t("docs.models.paramsTitle")}</h4>
          <p className="text-xs text-muted-foreground">{t("docs.models.params")}</p>
        </div>
      </Card>
    );
  }

  if (section === "media") {
    return (
      <div className="space-y-3">
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-muted-foreground" />
                {t("docs.media.title")}
              </span>
            }
            description={t("docs.media.desc")}
          />
        <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
          <p>{t("docs.media.line1")}</p>
          <CodeBlock
            label={t("docs.media.image")}
            value={`curl ${openaiBase}/images/generations \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "image-01", "prompt": "a red apple", "n": 1, "size": "1024x1024"}'`}
          />
          <CodeBlock
            label={t("docs.media.edit")}
            value={`curl ${openaiBase}/images/edits \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -F model=image-01 \\
  -F prompt="same character, new scene" \\
  -F image=@reference.png \\
  -F image=@second.png   # 1–16 references: repeat the field`}
          />
          <CodeBlock
            label={t("docs.media.jobs")}
            value={`# Submit, get 202 immediately, then poll — nothing holds the connection.
curl ${openaiBase}/media/jobs \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"capability":"image.generate","model":"image-01","prompt":"a 4K poster","size":"2048x2048"}'

curl ${openaiBase}/media/jobs/JOB_ID \\
  -H "Authorization: Bearer $RELAYAB_KEY"`}
          />
          <CodeBlock
            label={t("docs.media.video")}
            value={`curl ${openaiBase}/videos/generations \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "video-01", "prompt": "a wave"}'`}
          />
          <CodeBlock
            label={t("docs.media.tts")}
            value={`curl ${openaiBase}/audio/speech \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "tts-1", "input": "Hello!", "voice": "alloy"}' \\
  --output speech.mp3`}
          />
          <CodeBlock
            label={t("docs.media.stt")}
            value={`curl ${openaiBase}/audio/transcriptions \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -F model=stt-1 \\
  -F file=@speech.mp3`}
          />
          <CodeBlock
            label={t("docs.media.translate")}
            value={`curl ${openaiBase}/audio/translations \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -F model=whisper-1 \\
  -F file=@speech.mp3`}
          />
          <CodeBlock
            label={t("docs.media.music")}
            value={`curl ${openaiBase}/audio/music \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "music-01", "prompt": "lo-fi beat"}'`}
          />
          <CodeBlock
            label={t("docs.media.voices")}
            value={`curl ${openaiBase}/audio/voices \\
  -H "Authorization: Bearer $RELAYAB_KEY"`}
          />
          <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
            {t("docs.media.voicesNote")}
          </p>
          <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
            {t("docs.media.voicePicker")}
          </p>
          <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
            {t("docs.media.billing")}
          </p>
        </div>
      </Card>

    </div>
    );
  }

  if (section === "plans") {
    return (
      <div className="space-y-3">
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Package className="h-4 w-4 text-muted-foreground" />
                {t("docs.plans.title")}
              </span>
            }
            description={t("docs.plans.desc")}
          />
          <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
            <p>{t("docs.plans.line1")}</p>
            <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
              {t("docs.plans.endpoint")}
            </p>
            <CodeBlock
              label={t("docs.plans.baseUrl")}
              value={`OpenAI: ${openaiBase}\nAnthropic: ${anthropicBase}`}
            />
            <p>{t("docs.plans.pathNote")}</p>
            <CodeBlock
              label={t("docs.plans.example")}
              value={`curl -X POST "${openaiBase}/chat/completions" \\
  -H "Authorization: Bearer $PLAN_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "YOUR_MODEL_ID", "messages": [{"role": "user", "content": "Hello!"}]}'`}
            />
            <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
              {t("docs.plans.auth")}
            </p>
            <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
              {t("docs.plans.billing")}
            </p>
            <p>{t("docs.plans.client", { openaiBase })}</p>
          </div>
        </Card>

      </div>
    );
  }

  if (section === "vectors") {
    return (
      <div className="space-y-3">
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-muted-foreground" />
                {t("docs.vectors.title")}
              </span>
            }
            description={t("docs.vectors.desc")}
          />
          <div className="space-y-3 text-xs text-foreground/90 sm:space-y-4 sm:text-sm">
            <p>{t("docs.vectors.line1")}</p>
            <CodeBlock
              label={t("docs.vectors.embeddings")}
              value={`curl ${openaiBase}/embeddings \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "text-embedding-3-small", "input": "一段文本"}'`}
            />
            <p className="text-xs text-muted-foreground">
              {t("docs.vectors.embeddingsInput")}
            </p>
            <CodeBlock
              label={t("docs.vectors.rerank")}
              value={`curl ${openaiBase}/rerank \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "rerank-v3", "query": "想问的问题", "documents": ["候选一", "候选二"]}'`}
            />
            <p className="text-xs text-muted-foreground">
              {t("docs.vectors.rerankInput")}
            </p>
            <CodeBlock
              label={t("docs.vectors.moderations")}
              value={`curl ${openaiBase}/moderations \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model": "omni-moderation-latest", "input": "一段要判断的文字"}'`}
            />
            <p className="text-xs text-muted-foreground">
              {t("docs.vectors.moderationsInput")}
            </p>
            <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
              {t("docs.vectors.moderationsNote")}
            </p>
            <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
              {t("docs.vectors.billing")}
            </p>
            <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
              {t("docs.vectors.note")}
            </p>
          </div>
        </Card>

      </div>
    );
  }

  /*
   * Nothing renders the media page by accident any more.
   *
   * `media` used to be whatever fell past the last `if`, so *any* chapter id
   * this component did not recognise came out as the media page — under the
   * media page's own heading, with its own examples, looking entirely
   * plausible. Nothing hits that today because the two ids that are not prose
   * are routed away above it, but the type that would have caught it is
   * erased at runtime, and the next chapter added without a branch would land
   * here silently.
   *
   * So it says what happened instead. An unreachable branch is a bug; a page
   * that lies about which page it is is worse.
   */
  return (
    <Card className="p-3 sm:p-4">
      <CardHeader title={t("docs.unknown.title")} description={t("docs.unknown.desc")} />
      <p className="font-mono text-xs text-muted-foreground">{section}</p>
    </Card>
  );
}

function UrlRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-2 px-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 flex-1">
        <div className="text-xs uppercase tracking-wider text-muted-foreground sm:text-xs">
          {label}
        </div>
        <div className="mt-0.5 select-all break-all font-mono text-xs text-foreground sm:text-sm">
          {value}
        </div>
      </div>
      <CopyButton value={value} />
    </div>
  );
}

function CodeBlock({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <div className="text-xs font-medium text-muted-foreground">{label}</div>
        <CopyButton value={value} small />
      </div>
      <pre className="overflow-x-auto rounded-md border border-border bg-foreground/[0.03] px-2.5 py-2 text-xs font-mono leading-relaxed text-foreground sm:px-3 sm:py-2.5 sm:text-xs">
        {value}
      </pre>
    </div>
  );
}

function CopyButton({ value, small }: { value: string; small?: boolean }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size={small ? "sm" : "md"}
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
          <Check className="mr-1 h-3 w-3 sm:h-3.5 sm:w-3.5" />
          {t("docs.copy.copied")}
        </>
      ) : (
        <>
          <Copy className="mr-1 h-3 w-3 sm:h-3.5 sm:w-3.5" />
          {t("common.copy")}
        </>
      )}
    </Button>
  );
}
