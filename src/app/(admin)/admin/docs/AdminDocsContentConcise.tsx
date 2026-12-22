/**
 * The concise admin documentation: what an operator needs for each task, with
 * the long checklists, route tables and protocol references left to full mode.
 */
import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/Card";
import { MarkdownText } from "@/components/i18n/MarkdownText";
import type { AdminDocId, TFn } from "@/lib/docs/sections";

export function AdminDocsContentConcise({ section, t }: { section: AdminDocId; t: TFn }) {
  if (section === "quickstart") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader
          title={t("admin.docs.quickstart.title")}
          description={t("admin.docs.quickstart.desc")}
        />
        <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
          <li>{t("admin.docs.quickstart.step1")}</li>
          <li>{t("admin.docs.quickstart.step2")}</li>
          <li>{t("admin.docs.quickstart.step3")}</li>
          <li>{t("admin.docs.quickstart.step4")}</li>
          <li>{t("admin.docs.quickstart.step5")}</li>
        </ol>
      </Card>
    );
  }

  if (section === "concepts") {
    return (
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
    );
  }

  if (section === "overview") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader
          title={t("admin.docs.settings.title")}
          description={t("admin.docs.settings.desc")}
        />
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          <li>
            <span className="font-medium text-foreground">{t("admin.settings.publicUrl")}</span>
            ：{t("admin.settings.publicUrlHint")}
          </li>
          <li>
            <span className="font-medium text-foreground">{t("admin.settings.consoleUrl")}</span>
            ：{t("admin.settings.consoleUrlHint")}
          </li>
          <li>
            <span className="font-medium text-foreground">{t("admin.settings.realtimeTitle")}</span>
            ：{t("admin.docs.settings.realtime")}
          </li>
          <li>
            <span className="font-medium text-foreground">{t("admin.docsSettings.siteTitle")}</span>
            ：{t("admin.docsSettings.siteDesc")}
          </li>
        </ul>
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <Link href="/admin/settings" className="underline underline-offset-2">
            {t("admin.settings.title")}
          </Link>
        </p>
      </Card>
    );
  }

  if (section === "providers") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader
          title={t("admin.docs.provider.title")}
          description={t("admin.docs.provider.desc")}
        />
        <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
          <li>{t("admin.docs.add.step1")}</li>
          <li>{t("admin.docs.add.step2")}</li>
          <li>{t("admin.docs.add.step3")}</li>
          <li>{t("admin.docs.add.step4")}</li>
        </ol>
        <p className="mt-3 text-xs text-muted-foreground">{t("admin.docs.provider.realtime")}</p>
        <p className="mt-3 text-xs text-muted-foreground">
          <Link href="/admin/providers" className="underline underline-offset-2">
            {t("admin.docs.nav.providers")}
          </Link>
        </p>
      </Card>
    );
  }

  if (section === "plans") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader title={t("admin.docs.plans.title")} description={t("admin.docs.plans.desc")} />
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          <li>{t("admin.docs.plans.point1")}</li>
          <li>{t("admin.docs.plans.point2")}</li>
          <li>{t("admin.docs.plans.point4")}</li>
        </ul>
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <Link href="/admin/plans" className="underline underline-offset-2">
            {t("admin.docs.nav.plans")}
          </Link>
          <Link href="/dashboard/plans" className="underline underline-offset-2">
            {t("admin.docs.plans.userPage")}
          </Link>
        </p>
      </Card>
    );
  }

  if (section === "media") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader title={t("admin.docs.media.title")} description={t("admin.docs.media.desc")} />
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          <li>{t("admin.docs.media.rule1")}</li>
          <li>{t("admin.docs.media.rule2")}</li>
          <li>{t("admin.docs.media.rule3")}</li>
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">
          <Link href="/admin/media-providers" className="underline underline-offset-2">
            {t("admin.docs.nav.media")}
          </Link>
        </p>
      </Card>
    );
  }

  if (section === "search") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader
          title={t("admin.docs.search.title")}
          description={<MarkdownText text={t("admin.docs.search.desc")} />}
        />
        <p className="text-xs text-muted-foreground">
          <Link href="/admin/search" className="underline underline-offset-2">
            {t("admin.search.title")}
          </Link>
        </p>
      </Card>
    );
  }

  if (section === "usage") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader title={t("admin.docs.quota.title")} description={t("admin.docs.quota.desc")} />
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          <li>{t("admin.docs.quota.point1")}</li>
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">
          <Link href="/admin/usage" className="underline underline-offset-2">
            {t("usage.title")}
          </Link>
        </p>
      </Card>
    );
  }

  if (section === "assistant") {
    return (
      <Card className="p-3 sm:p-4">
        <CardHeader
          title={t("admin.docs.assistant.title")}
          description={t("admin.docs.assistant.desc")}
        />
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          <li>{t("admin.docs.assistant.limits.approval")}</li>
          <li>{t("admin.docs.assistant.limits.keys")}</li>
          <li>{t("admin.docs.assistant.limits.withdraw")}</li>
        </ul>
      </Card>
    );
  }

  return null;
}
