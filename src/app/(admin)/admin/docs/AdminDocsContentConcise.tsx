/**
 * The concise admin documentation: one task per chapter, with detailed
 * checklists and protocol references kept in full mode.
 */
import Link from "next/link";
import { DocSteps, DocTask } from "@/components/docs/DocBlocks";
import { MarkdownText } from "@/components/i18n/MarkdownText";
import type { AdminDocId, TFn } from "@/lib/docs/sections";

export function AdminDocsContentConcise({ section, t }: { section: AdminDocId; t: TFn }) {
  if (section === "quickstart") {
    return (
      <DocTask title={t("admin.docs.quickstart.title")}>
        <DocSteps
          steps={[
            <Link href="/admin/settings" className="underline underline-offset-2">
              {t("admin.docs.quickstart.step1")}
            </Link>,
            <Link href="/admin/providers" className="underline underline-offset-2">
              {t("admin.docs.quickstart.step2")}
            </Link>,
            <Link href="/admin/accounts/users" className="underline underline-offset-2">
              {t("admin.docs.quickstart.step3")}
            </Link>,
            <Link href="/dashboard/models" className="underline underline-offset-2">
              {t("admin.docs.quickstart.step4")}
            </Link>,
            <Link href="/admin/usage" className="underline underline-offset-2">
              {t("admin.docs.quickstart.step5")}
            </Link>,
          ]}
        />
      </DocTask>
    );
  }

  if (section === "concepts") {
    return (
      <DocTask title={t("admin.docs.concepts.title")}>
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          <li>{t("admin.docs.concepts.point1")}</li>
          <li>{t("admin.docs.concepts.point2")}</li>
          <li>{t("admin.docs.concepts.point3")}</li>
          <li>{t("admin.docs.concepts.point4")}</li>
        </ul>
      </DocTask>
    );
  }

  if (section === "overview") {
    return (
      <DocTask title={t("admin.docs.settings.title")}>
        <ul className="space-y-2 text-sm text-muted-foreground">
          <li>
            <span className="font-medium text-foreground">{t("admin.settings.publicUrl")}</span>
            {" — "}
            {t("admin.settings.publicUrlHint")}
          </li>
          <li>
            <span className="font-medium text-foreground">{t("admin.settings.consoleUrl")}</span>
            {" — "}
            {t("admin.settings.consoleUrlHint")}
          </li>
          <li>
            <span className="font-medium text-foreground">{t("admin.docsSettings.siteTitle")}</span>
            {" — "}
            {t("admin.docsSettings.siteDesc")}
          </li>
        </ul>
        <p className="text-xs text-muted-foreground">
          <Link href="/admin/settings" className="underline underline-offset-2">
            {t("admin.settings.title")}
          </Link>
        </p>
      </DocTask>
    );
  }

  if (section === "providers") {
    return (
      <DocTask title={t("admin.docs.provider.title")}>
        <DocSteps
          steps={[
            t("admin.docs.add.step1"),
            t("admin.docs.add.step2"),
            t("admin.docs.add.step3"),
            t("admin.docs.add.step4"),
          ]}
        />
        <p className="text-xs text-muted-foreground">
          <Link href="/admin/providers" className="underline underline-offset-2">
            {t("admin.docs.nav.providers")}
          </Link>
        </p>
      </DocTask>
    );
  }

  if (section === "plans") {
    return (
      <DocTask title={t("admin.docs.plans.title")}>
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          <li>{t("admin.docs.plans.point1")}</li>
          <li>{t("admin.docs.plans.point2")}</li>
          <li>{t("admin.docs.plans.point4")}</li>
        </ul>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <Link href="/admin/providers/plans" className="underline underline-offset-2">
            {t("admin.docs.nav.plans")}
          </Link>
          <Link href="/dashboard/plans" className="underline underline-offset-2">
            {t("admin.docs.plans.userPage")}
          </Link>
        </p>
      </DocTask>
    );
  }

  if (section === "media") {
    return (
      <DocTask title={t("admin.docs.media.title")}>
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          <li>{t("admin.docs.media.rule1")}</li>
          <li>{t("admin.docs.media.rule2")}</li>
          <li>{t("admin.docs.media.rule3")}</li>
        </ul>
        <p className="text-xs text-muted-foreground">
          <Link href="/admin/providers/media" className="underline underline-offset-2">
            {t("admin.docs.nav.media")}
          </Link>
        </p>
      </DocTask>
    );
  }

  if (section === "search") {
    return (
      <DocTask title={t("admin.docs.search.title")}>
        <p className="text-sm text-muted-foreground">
          <MarkdownText text={t("admin.docs.search.desc")} />
        </p>
        <p className="text-xs text-muted-foreground">
          <Link href="/admin/providers/search" className="underline underline-offset-2">
            {t("admin.search.title")}
          </Link>
        </p>
      </DocTask>
    );
  }

  if (section === "usage") {
    return (
      <DocTask title={t("admin.docs.quota.title")}>
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          <li>{t("admin.docs.quota.point1")}</li>
        </ul>
        <p className="text-xs text-muted-foreground">
          <Link href="/admin/usage" className="underline underline-offset-2">
            {t("usage.title")}
          </Link>
        </p>
      </DocTask>
    );
  }

  if (section === "assistant") {
    return (
      <DocTask title={t("admin.docs.assistant.title")}>
        <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
          <li>{t("admin.docs.assistant.limits.approval")}</li>
          <li>{t("admin.docs.assistant.limits.keys")}</li>
          <li>{t("admin.docs.assistant.limits.withdraw")}</li>
        </ul>
      </DocTask>
    );
  }

  return null;
}
