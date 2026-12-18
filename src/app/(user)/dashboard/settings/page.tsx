import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { Card, CardHeader } from "@/components/ui/Card";
import { getT } from "@/lib/i18n/server";
import { SectionPageLayout } from "@/components/layouts";
import { ChangePasswordForm } from "./ChangePasswordForm";
import { DisplayNameForm } from "./DisplayNameForm";
import { TimezoneForm } from "./TimezoneForm";
import { cachedGetUserById } from "@/lib/db/data-cache";
import { DEFAULT_TIMEZONE } from "@/lib/db/types";
import { getSiteBrand } from "@/lib/site";
import { supportContactHref } from "@/lib/site-brand";

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { t } = await getT();

  // Use cached function to avoid redundant Redis calls
  const fresh = await cachedGetUserById(user.id);
  const displayName = fresh?.displayName ?? user.displayName ?? user.username;
  const brand = await getSiteBrand();
  const supportHref = brand.supportContact ? supportContactHref(brand.supportContact) : null;

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("settings.title")}</SectionPageLayout.Title>
      {/* No description: the three cards below are the settings, and each one
          is titled. The assistant's credential used to be a fourth card here;
          it now lives in the ⋮ of its own row in the dashboard's key list,
          beside the other credentials whose lifetime it shares. */}
      <SectionPageLayout.Content>
        {/* Two columns from `lg`, the same rhythm as the admin settings page:
            four cards that each answer one question read as one grid instead
            of four full-width bands with a screen of scrolling between them. */}
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader
              title={t("settings.profile.title")}
              description={t("settings.profile.desc")}
            />
            <DisplayNameForm
              initialDisplayName={displayName}
              username={user.username}
            />
          </Card>
          <Card>
            <CardHeader
              title={t("settings.timezone.title")}
              description={t("settings.timezone.desc")}
            />
            <TimezoneForm initialTimezone={fresh?.timezone ?? DEFAULT_TIMEZONE} />
          </Card>
          <Card>
            {/* No description: the three fields below are labelled 当前密码、
                新密码、确认新密码, which is the whole sentence. */}
            <CardHeader title={t("settings.password.title")} />
            <ChangePasswordForm />
          </Card>
          <Card>
            <CardHeader
              title={t("settings.site.title")}
              description={t("settings.site.desc")}
            />
            <dl className="space-y-3 text-sm">
              <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-4">
                <dt className="w-28 shrink-0 text-muted-foreground">
                  {t("admin.docsSettings.siteName")}
                </dt>
                <dd className="font-medium text-foreground">{brand.name}</dd>
              </div>
              {brand.description && (
                <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-4">
                  <dt className="w-28 shrink-0 text-muted-foreground">
                    {t("admin.docsSettings.siteDescription")}
                  </dt>
                  <dd className="text-foreground">{brand.description}</dd>
                </div>
              )}
              {brand.supportContact && (
                <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-4">
                  <dt className="w-28 shrink-0 text-muted-foreground">
                    {t("admin.docsSettings.supportContact")}
                  </dt>
                  <dd className="text-foreground">
                    {supportHref ? (
                      <a
                        href={supportHref}
                        target={supportHref.startsWith("http") ? "_blank" : undefined}
                        rel={supportHref.startsWith("http") ? "noreferrer noopener" : undefined}
                        className="text-primary underline-offset-2 hover:underline"
                      >
                        {brand.supportContact}
                      </a>
                    ) : (
                      brand.supportContact
                    )}
                  </dd>
                </div>
              )}
            </dl>
          </Card>
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
