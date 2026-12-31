/**
 * app/(admin)/admin/docs/AdminDocsContent.tsx
 *
 * One page of the admin operator reference. The reader (UserDocsApp) owns the
 * outline and prev/next; this file only renders the section body.
 *
 * The chapters are consolidated: setup/settings/ops, provider configuration
 * with its protocol and troubleshooting, media with its protocol and judge,
 * and quota with usage. Each chapter is one task, so the outline no longer
 * carries a row of one-card pages.
 */
import Link from "next/link";
import {
  Bot,
  Coins,
  CreditCard,
  LifeBuoy,
  MessageSquare,
  Route,
  Server,
  ShieldAlert,
  Split,
  Tags,
  Wrench,
  BarChart3,
  Image as ImageIcon,
  FileCode,
  Search,
  Settings,
} from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { DocWarning } from "@/components/docs/DocBlocks";
import { MarkdownText } from "@/components/i18n/MarkdownText";
import { ProtocolReference } from "@/components/docs/ProtocolReference";
import { SpecCheckReference } from "@/components/docs/SpecCheckReference";
import type { AdminDocId, TFn } from "@/lib/docs/sections";

export function AdminDocsContent({ section, t }: { section: AdminDocId; t: TFn }) {
  if (section === "quickstart") {
    return (
      <div className="space-y-3">
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={t("admin.docs.quickstart.title")}
            description={t("admin.docs.quickstart.desc")}
          />
          <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              <Link href="/admin/settings" className="underline underline-offset-2">
                {t("admin.docs.quickstart.step1")}
              </Link>
            </li>
            <li>
              <Link href="/admin/providers" className="underline underline-offset-2">
                {t("admin.docs.quickstart.step2")}
              </Link>
            </li>
            <li>
              <Link href="/admin/accounts/users" className="underline underline-offset-2">
                {t("admin.docs.quickstart.step3")}
              </Link>
            </li>
            <li>
              <Link href="/dashboard/models" className="underline underline-offset-2">
                {t("admin.docs.quickstart.step4")}
              </Link>
            </li>
            <li>
              <Link href="/admin/usage" className="underline underline-offset-2">
                {t("admin.docs.quickstart.step5")}
              </Link>
            </li>
          </ol>
        </Card>
      </div>
    );
  }

  if (section === "concepts") {
    return (
      <div className="space-y-3">
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={t("admin.docs.concepts.title")}
            description={t("admin.docs.concepts.desc")}
          />
          <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>{t("admin.docs.concepts.point1")}</li>
            <li>{t("admin.docs.concepts.point2")}</li>
            <li>{t("admin.docs.concepts.point3")}</li>
            <li>{t("admin.docs.concepts.point4")}</li>
          </ul>
        </Card>
      </div>
    );
  }

  if (section === "overview") {
    return (
      <div className="space-y-3">
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <CardTitle icon={<Settings className="h-4 w-4" />}>
                {t("admin.docs.settings.title")}
              </CardTitle>
            }
            description={t("admin.docs.settings.desc")}
          />
          <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              <span className="font-medium text-foreground">
                {t("admin.settings.publicUrl")}
              </span>
              ：{t("admin.settings.publicUrlHint")}
            </li>
            <li>
              <span className="font-medium text-foreground">
                {t("admin.settings.consoleUrl")}
              </span>
              ：{t("admin.settings.consoleUrlHint")}
            </li>
            <li>
              <span className="font-medium text-foreground">
                {t("admin.docsSettings.siteTitle")}
              </span>
              ：{t("admin.docsSettings.siteDesc")}
            </li>
          </ul>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            {t("admin.docs.settings.siteFields")}
          </p>
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <Link href="/admin/settings" className="underline underline-offset-2">
              {t("admin.settings.title")}
            </Link>
          </p>
        </Card>

        <Card className="p-3 sm:p-4">
          <CardHeader
            title={<CardTitle icon={<Wrench className="h-4 w-4" />}>{t("admin.docs.ops.title")}</CardTitle>}
            description={t("admin.docs.ops.desc")}
          />
          <pre className="overflow-x-auto rounded-md border border-border bg-foreground/[0.03] px-3 py-2.5 font-mono text-xs leading-relaxed text-foreground">
            {`pnpm bootstrap-admin --username <name> [--password <pw>]
pnpm reset-password --username <name>
pnpm rotate-key
pnpm list-usage [--user <name>] [--days N]`}
          </pre>
          <p className="mt-3 text-xs text-muted-foreground">
            <Link href="/docs" className="underline underline-offset-2">
              {t("docs.title")}
            </Link>
          </p>
        </Card>
      </div>
    );
  }

  if (section === "providers") {
    return (
      <div className="space-y-3">
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={<CardTitle icon={<Server className="h-4 w-4" />}>{t("admin.docs.provider.title")}</CardTitle>}
            description={t("admin.docs.provider.desc")}
          />
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>{t("admin.docs.provider.kind")}</li>
            <li>{t("admin.docs.provider.baseUrl")}</li>
            <li>{t("admin.docs.provider.headers")}</li>
            <li>{t("admin.docs.provider.routes")}</li>
            <li>{t("admin.docs.provider.routesTrap")}</li>
            <li>{t("admin.docs.provider.modes")}</li>
            <li>{t("admin.docs.provider.specs")}</li>
            <li>{t("admin.docs.provider.textProtocol")}</li>
          </ul>
        </Card>

        <Card className="border-primary/20 bg-primary/[0.03] p-3 sm:p-4">
          <CardHeader
            title={<CardTitle icon={<Split className="h-4 w-4" />}>{t("admin.docs.add.title")}</CardTitle>}
            description={t("admin.docs.add.desc")}
          />
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-foreground/90">
            <li>{t("admin.docs.add.step1")}</li>
            <li>{t("admin.docs.add.step2")}</li>
            <li>{t("admin.docs.add.step3")}</li>
            <li>{t("admin.docs.add.step4")}</li>
          </ol>
          <DocWarning className="mt-3">{t("admin.docs.add.why")}</DocWarning>
          <p className="mt-2 text-xs text-muted-foreground">{t("admin.docs.add.note")}</p>
          {/* The other direction: a vendor that only speaks Anthropic is still
              reachable from the OpenAI side, because the gateway translates. */}
          <p className="mt-3 rounded-md border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
            {t("admin.docs.add.translate")}
          </p>
        </Card>

        <Card className="p-3 sm:p-4">
          <CardHeader
            title={<CardTitle icon={<Route className="h-4 w-4" />}>{t("admin.docs.routes.title")}</CardTitle>}
            description={t("admin.docs.routes.desc")}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">{t("admin.docs.routes.col.endpoint")}</th>
                  <th className="py-2 pr-3 font-medium">{t("admin.docs.routes.col.base")}</th>
                  <th className="py-2 font-medium">{t("admin.docs.routes.col.format")}</th>
                </tr>
              </thead>
              <tbody className="text-muted-foreground">
                {/* Written out literally (not mapped) so the i18n scanner
                    in tests/unit/i18n-usage.test.ts can see every key. */}
                <tr className="border-b border-border/60">
                  <td className="py-2 pr-3 align-top font-mono text-xs text-foreground">
                    {t("admin.docs.routes.r1.endpoint")}
                  </td>
                  <td className="py-2 pr-3 align-top text-xs">{t("admin.docs.routes.r1.base")}</td>
                  <td className="py-2 align-top text-xs">{t("admin.docs.routes.r1.format")}</td>
                </tr>
                <tr className="border-b border-border/60">
                  <td className="py-2 pr-3 align-top font-mono text-xs text-foreground">
                    {t("admin.docs.routes.r2.endpoint")}
                  </td>
                  <td className="py-2 pr-3 align-top text-xs">{t("admin.docs.routes.r2.base")}</td>
                  <td className="py-2 align-top text-xs">{t("admin.docs.routes.r2.format")}</td>
                </tr>
                <tr className="border-b border-border/60">
                  <td className="py-2 pr-3 align-top font-mono text-xs text-foreground">
                    {t("admin.docs.routes.r3.endpoint")}
                  </td>
                  <td className="py-2 pr-3 align-top text-xs">{t("admin.docs.routes.r3.base")}</td>
                  <td className="py-2 align-top text-xs">{t("admin.docs.routes.r3.format")}</td>
                </tr>
                {/* A vendor that publishes Google's own API: the base is not an
                    OpenAI-compatible one, and the format says so. */}
                <tr>
                  <td className="py-2 pr-3 align-top font-mono text-xs text-foreground">
                    {t("admin.docs.routes.r4.endpoint")}
                  </td>
                  <td className="py-2 pr-3 align-top text-xs">{t("admin.docs.routes.r4.base")}</td>
                  <td className="py-2 align-top text-xs">{t("admin.docs.routes.r4.format")}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="p-3 sm:p-4">
          <CardHeader
            title={<CardTitle icon={<Tags className="h-4 w-4" />}>{t("admin.docs.mapping.title")}</CardTitle>}
            description={t("admin.docs.mapping.desc")}
          />
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>{t("admin.docs.mapping.rule1")}</li>
            <li>{t("admin.docs.mapping.rule2")}</li>
            <li>{t("admin.docs.mapping.rule3")}</li>
          </ul>
        </Card>

        <Card className="p-3 sm:p-4">
          <CardHeader
            title={<CardTitle icon={<LifeBuoy className="h-4 w-4" />}>{t("admin.docs.trouble.title")}</CardTitle>}
            description={t("admin.docs.trouble.desc")}
          />
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>{t("admin.docs.trouble.step1")}</li>
            <li>{t("admin.docs.trouble.step2")}</li>
            <li>{t("admin.docs.trouble.step3")}</li>
          </ol>
        </Card>

        {/*
          The text protocol, rendered from the repository file itself.

          It was the one protocol with no way out of the file: the media one and
          the search one each had a reader and a chapter, and the text one — the
          protocol an ordinary provider row is actually configured with — was
          announced in a bullet and then never shown. An operator who wanted to
          know what `clamp` meant, or which modes existed, had to go and read
          the repository.
        */}
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <CardTitle icon={<FileCode className="h-4 w-4" />}>
                {t("admin.docs.textProtocol.title")}
              </CardTitle>
            }
            description={t("admin.docs.textProtocol.desc")}
          />
          <ProtocolReference kind="text" />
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
              <CardTitle icon={<CreditCard className="h-4 w-4" />}>{t("admin.docs.plans.title")}</CardTitle>
            }
            description={t("admin.docs.plans.desc")}
          />
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>{t("admin.docs.plans.point1")}</li>
            <li>{t("admin.docs.plans.point2")}</li>
            <li>{t("admin.docs.plans.point3")}</li>
            <li>{t("admin.docs.plans.point4")}</li>
          </ul>
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <Link href="/admin/providers/plans" className="underline underline-offset-2">
              {t("admin.docs.nav.plans")}
            </Link>
            <Link href="/dashboard/plans" className="underline underline-offset-2">
              {t("admin.docs.plans.userPage")}
            </Link>
          </p>
        </Card>

        {/* The protocol, rendered from `docs/套餐透传协议/README.md` itself.
            It is the only adapter protocol whose rules are 401s rather than
            translations, so it is the one an operator reads before the first
            request rather than after the first failure. */}
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <CardTitle icon={<FileCode className="h-4 w-4" />}>
                {t("admin.docs.plans.protocol.title")}
              </CardTitle>
            }
            description={t("admin.docs.plans.protocol.desc")}
          />
          <ProtocolReference kind="plans" />
        </Card>
      </div>
    );
  }

  if (section === "media") {
    return (
      <div className="space-y-3">
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <CardTitle icon={<ImageIcon className="h-4 w-4" />}>
                {t("admin.docs.media.title")}
              </CardTitle>
            }
            description={t("admin.docs.media.desc")}
          />
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>{t("admin.docs.media.rule1")}</li>
            <li>{t("admin.docs.media.rule2")}</li>
            <li>{t("admin.docs.media.rule3")}</li>
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            <Link href="/admin/providers/media" className="underline underline-offset-2">
              {t("admin.docs.nav.media")}
            </Link>
          </p>
        </Card>

        {/* The full protocol, rendered from the repository file itself. */}
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <CardTitle icon={<FileCode className="h-4 w-4" />}>
                {t("admin.docs.protocol.title")}
              </CardTitle>
            }
            description={t("admin.docs.protocol.desc")}
          />
          <ProtocolReference />
        </Card>

        {/* The judge checks the protocol above, so it lives in the same
            chapter instead of on a short page of its own. */}
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <CardTitle icon={<FileCode className="h-4 w-4" />}>
                {t("admin.docs.specCheck.title")}
              </CardTitle>
            }
            description={t("admin.docs.specCheck.desc")}
          />
          <pre className="overflow-x-auto rounded-md border border-border bg-foreground/[0.03] px-3 py-2.5 font-mono text-xs leading-relaxed text-foreground">
            {`pnpm spec-check <file.json>        # {"models":…,"specs":[…]}`}
          </pre>
          <p className="mt-3 text-xs text-muted-foreground">{t("admin.docs.specCheck.fixtures")}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            <a href="/spec-check.html" target="_blank" rel="noreferrer" className="underline underline-offset-2">
              {t("admin.docs.specCheck.openStandalone")}
            </a>
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            <Link href="/admin/docs/media" className="underline underline-offset-2">
              {t("admin.docs.nav.media")}
            </Link>
          </p>
        </Card>

        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <CardTitle icon={<FileCode className="h-4 w-4" />}>
                {t("admin.docs.specCheck.usage")}
              </CardTitle>
            }
            description={t("admin.docs.specCheck.readonly")}
          />
          <SpecCheckReference />
        </Card>
      </div>
    );
  }

  if (section === "search") {
    return (
      <div className="space-y-3">
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <CardTitle icon={<Search className="h-4 w-4" />}>{t("admin.docs.search.title")}</CardTitle>
            }
            description={<MarkdownText text={t("admin.docs.search.desc")} />}
          />
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>
              <MarkdownText text={t("admin.docs.search.arch")} />
            </li>
            <li>
              <MarkdownText text={t("admin.docs.search.config")} />
            </li>
            <li>
              <MarkdownText text={t("admin.docs.search.panel")} />
            </li>
            <li>
              <MarkdownText text={t("admin.docs.search.security")} />
            </li>
            <li>
              <MarkdownText text={t("admin.docs.search.assistant")} />
            </li>
            <li>
              <MarkdownText text={t("admin.docs.search.trouble")} />
            </li>
          </ul>
        </Card>
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <CardTitle icon={<Wrench className="h-4 w-4" />}>
                {t("admin.search.title")}
              </CardTitle>
            }
            description={t("admin.search.desc")}
          />
          <Link href="/admin/providers/search" className="text-sm text-primary hover:underline">
            /admin/providers/search
          </Link>
        </Card>
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <CardTitle icon={<FileCode className="h-4 w-4" />}>
                {t("admin.docs.searchProtocol.title")}
              </CardTitle>
            }
            description={t("admin.docs.searchProtocol.desc")}
          />
          <ProtocolReference kind="search" />
        </Card>
      </div>
    );
  }

  if (section === "usage") {
    return (
      <div className="space-y-3">
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={<CardTitle icon={<Coins className="h-4 w-4" />}>{t("admin.docs.quota.title")}</CardTitle>}
            description={t("admin.docs.quota.desc")}
          />
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>{t("admin.docs.quota.point1")}</li>
            <li>{t("admin.docs.quota.point2")}</li>
            <li>{t("admin.docs.quota.point3")}</li>
          </ul>
        </Card>

        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <CardTitle icon={<BarChart3 className="h-4 w-4" />}>
                {t("admin.docs.usage.title")}
              </CardTitle>
            }
            description={t("admin.docs.usage.desc")}
          />
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>{t("admin.docs.usage.rule1")}</li>
            <li>{t("admin.docs.usage.rule2")}</li>
            <li>{t("admin.docs.usage.rule3")}</li>
            <li>{t("admin.docs.usage.rule4")}</li>
            <li>{t("admin.docs.usage.rule5")}</li>
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">
            <Link href="/admin/usage" className="underline underline-offset-2">
              {t("usage.title")}
            </Link>
          </p>
        </Card>
      </div>
    );
  }

  if (section === "assistant") {
    return (
      <>
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <CardTitle icon={<Bot className="h-4 w-4" />}>{t("admin.docs.assistant.title")}</CardTitle>
            }
            description={t("admin.docs.assistant.desc")}
          />
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>{t("admin.docs.assistant.audit")}</li>
            <li>{t("admin.docs.assistant.bulk")}</li>
            <li>{t("admin.docs.assistant.docs")}</li>
            <li>{t("admin.docs.assistant.media")}</li>
            <li>{t("admin.docs.assistant.voice")}</li>
          </ul>
        </Card>
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <CardTitle icon={<ShieldAlert className="h-4 w-4" />}>{t("admin.docs.assistant.limits.title")}</CardTitle>
            }
            description={t("admin.docs.assistant.limits.desc")}
          />
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>{t("admin.docs.assistant.limits.approval")}</li>
            <li>{t("admin.docs.assistant.limits.withdraw")}</li>
            <li>{t("admin.docs.assistant.limits.keys")}</li>
            <li>{t("admin.docs.assistant.limits.budget")}</li>
          </ul>
        </Card>
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={
              <CardTitle icon={<MessageSquare className="h-4 w-4" />}>{t("admin.docs.assistant.ask.title")}</CardTitle>
            }
            description={t("admin.docs.assistant.ask.desc")}
          />
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>{t("admin.docs.assistant.ask.oneShot")}</li>
            <li>{t("admin.docs.assistant.ask.verify")}</li>
            <li>{t("admin.docs.assistant.ask.source")}</li>
          </ul>
        </Card>
      </>
    );
  }

  // The outline's ids are the only ones that reach this component, and every
  // one of them has a branch above. A chapter without a branch would render
  // something plausible rather than nothing, so it renders nothing.
  return null;
}

function CardTitle({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-2">
      <span className="text-muted-foreground">{icon}</span>
      {children}
    </span>
  );
}
