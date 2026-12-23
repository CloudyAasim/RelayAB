import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { cachedBuildModelCatalog, cachedGetSettings } from "@/lib/db/data-cache";
import { loadConfig } from "@/lib/config";
import { CollapsibleCard } from "@/components/ui/CollapsibleCard";
import { SectionPageLayout } from "@/components/layouts";
import { getT } from "@/lib/i18n/server";
import { discoverAudioModels } from "@/lib/realtime/pipeline";
import { SettingsForm } from "./SettingsForm";
import { DocsSiteForm, type SiteDocsValues } from "./DocsSiteForm";
import {
  RealtimeSettingsForm,
  type RealtimeAudioModels,
  type RealtimeModelOption,
  type RealtimeSettingsValues,
} from "./RealtimeSettingsForm";
import type { SiteIcon } from "@/lib/db/settings";

export const dynamic = "force-dynamic";

/**
 * System settings.
 *
 * Each card is a form with its own button and sends only its own fields. They
 * used to be one component and one button, which meant saving the support
 * contact also rewrote the custom pages and the per-model notes from whatever
 * the form happened to be holding.
 *
 * Every card folds and starts folded: the page is visited to change one thing,
 * and the header of each card already shows the current value. The bodies stay
 * mounted so collapsing never discards half-typed edits.
 *
 * The per-model notes and the custom documentation pages are not here any more:
 * both are lists over everything the deployment serves, and both live on
 * `/admin/model-notes`.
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
  // Optional, not required-and-undefined: the form treats an absent field as an
  // empty one, and a required key that is always undefined is a different type
  // than the one the form takes.
  let site: SiteDocsValues = {};
  let icons: SiteIcon[] = [];
  let realtime: RealtimeSettingsValues = {};
  let realtimeModels: RealtimeModelOption[] = [];
  let realtimeAudioModels: RealtimeAudioModels = { stt: [], tts: [] };

  try {
    const settings = await cachedGetSettings();
    dbPublicUrl = settings.publicUrl;
    dbConsoleUrl = settings.consoleUrl;
    site = {
      ...(settings.siteName !== undefined && { siteName: settings.siteName }),
      ...(settings.siteDescription !== undefined && { siteDescription: settings.siteDescription }),
      ...(settings.supportContact !== undefined && { supportContact: settings.supportContact }),
      ...(settings.publicCatalog !== undefined && { publicCatalog: settings.publicCatalog }),
    };
    icons = settings.siteIcons ?? [];
    realtime = {
      enabled: settings.realtimeEnabled === true,
      ...(settings.realtimeDefaultModel !== undefined && {
        defaultModel: settings.realtimeDefaultModel,
      }),
      ...(settings.realtimeDefaultSttModel !== undefined && {
        defaultSttModel: settings.realtimeDefaultSttModel,
      }),
      ...(settings.realtimeDefaultTtsModel !== undefined && {
        defaultTtsModel: settings.realtimeDefaultTtsModel,
      }),
    };
  } catch (e) {
    console.error("Failed to load settings:", e);
  }

  try {
    const catalog = await cachedBuildModelCatalog();
    realtimeModels = catalog.models
      .filter((model) => model.kind === "chat" && !model.planId)
      .map((model) => ({ id: model.id, label: model.displayName }));
    realtimeAudioModels = await discoverAudioModels();
  } catch (e) {
    console.error("Failed to load realtime model options:", e);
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
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <CollapsibleCard
            title={t("admin.settings.publicUrl")}
            meta={currentUrl || t("admin.settings.notSet")}
            keepMounted
          >
            <SettingsForm currentUrl={currentUrl} />
          </CollapsibleCard>

          <CollapsibleCard
            title={t("admin.settings.consoleUrl")}
            meta={currentConsoleUrl || t("admin.settings.consoleFollows")}
            keepMounted
          >
            <SettingsForm
              currentUrl={currentConsoleUrl}
              field="consoleUrl"
              placeholder="https://platform.example.com"
            />
          </CollapsibleCard>

          <div className="lg:col-span-2">
            <RealtimeSettingsForm
              initial={realtime}
              models={realtimeModels}
              audioModels={realtimeAudioModels}
            />
          </div>

          <div className="lg:col-span-2">
            <DocsSiteForm initial={site} icons={icons} defaultOpen={false} />
          </div>
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
