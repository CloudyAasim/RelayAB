import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { cachedGetSettings } from "@/lib/db/data-cache";
import { loadConfig } from "@/lib/config";
import { Card } from "@/components/ui/Card";
import { SectionPageLayout } from "@/components/layouts";
import { getT } from "@/lib/i18n/server";
import { SettingsForm } from "./SettingsForm";
import { DocsPagesForm, type DocsPageValues } from "./DocsPagesForm";
import { DocsSiteForm, type SiteDocsValues } from "./DocsSiteForm";

export const dynamic = "force-dynamic";

/**
 * System settings.
 *
 * Each card is a form with its own button and sends only its own fields. They
 * used to be one component and one button, which meant saving the support
 * contact also rewrote the custom pages and the per-model notes from whatever
 * the form happened to be holding.
 *
 * The per-model notes are not here at all any more — they are a list over every
 * model the deployment serves, and they have their own page.
 */
export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const { t } = await getT();

  let dbPublicUrl: string | undefined;
  let dbConsoleUrl: string | undefined;
  let envPublicUrl: string | null = null;
  let envConsoleUrl: string | null = null;
  let docsPages: DocsPageValues["docPages"] = [];
  // Optional, not required-and-undefined: the form treats an absent field as an
  // empty one, and a required key that is always undefined is a different type
  // than the one the form takes.
  let site: SiteDocsValues = {};

  try {
    const settings = await cachedGetSettings();
    dbPublicUrl = settings.publicUrl;
    dbConsoleUrl = settings.consoleUrl;
    docsPages = settings.docPages ?? [];
    site = {
      ...(settings.siteName !== undefined && { siteName: settings.siteName }),
      ...(settings.siteDescription !== undefined && { siteDescription: settings.siteDescription }),
      ...(settings.supportContact !== undefined && { supportContact: settings.supportContact }),
      ...(settings.publicCatalog !== undefined && { publicCatalog: settings.publicCatalog }),
    };
  } catch (e) {
    console.error("Failed to load settings:", e);
  }

  try {
    const cfg = loadConfig();
    envPublicUrl = cfg.RELAY_PUBLIC_URL ?? null;
    envConsoleUrl = cfg.RELAY_CONSOLE_URL ?? null;
  } catch {
    // Config not available
  }

  const currentUrl = dbPublicUrl ?? envPublicUrl ?? "";
  const currentConsoleUrl = dbConsoleUrl ?? envConsoleUrl ?? "";

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("admin.settings.title")}</SectionPageLayout.Title>
      {/* No description: the three cards below are the page's contents, and
          they are titled. */}
      <SectionPageLayout.Content>
        <div className="space-y-6">
          <Card className="max-w-2xl">
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-medium mb-1">{t("admin.settings.publicUrl")}</h3>
                <p className="mb-3 text-sm text-muted-foreground">
                  {t("admin.settings.publicUrlHint")}
                </p>
                <SettingsForm currentUrl={currentUrl} envConfigured={!!envPublicUrl} />
              </div>
              <div className="border-t pt-4">
                <h3 className="text-lg font-medium mb-1">{t("admin.settings.consoleUrl")}</h3>
                <p className="mb-3 text-sm text-muted-foreground">
                  {t("admin.settings.consoleUrlHint")}
                </p>
                <SettingsForm
                  currentUrl={currentConsoleUrl}
                  envConfigured={!!envConsoleUrl}
                  field="consoleUrl"
                  placeholder="https://platform.example.com"
                />
              </div>
            </div>
          </Card>

          <DocsSiteForm initial={site} />
          <DocsPagesForm initial={docsPages} />
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
