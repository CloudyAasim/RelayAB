import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { CollapsibleCard } from "@/components/ui/CollapsibleCard";
import { getT } from "@/lib/i18n/server";
import { SectionPageLayout } from "@/components/layouts";
import { ChangePasswordForm } from "./ChangePasswordForm";
import { DisplayNameForm } from "./DisplayNameForm";
import { RealtimeModelForm, type RealtimeModelChoice } from "./RealtimeModelForm";
import { TimezoneForm } from "./TimezoneForm";
import { cachedBuildModelCatalog, cachedGetSettings, cachedGetUserById } from "@/lib/db/data-cache";
import { DEFAULT_TIMEZONE } from "@/lib/db/types";
import { timezoneLabelKey } from "@/lib/timezone";

export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { t } = await getT();

  // Use cached function to avoid redundant Redis calls
  const fresh = await cachedGetUserById(user.id);
  const displayName = fresh?.displayName ?? user.displayName ?? user.username;
  const timezone = fresh?.timezone ?? DEFAULT_TIMEZONE;

  let realtimeModels: RealtimeModelChoice[] = [];
  let realtimeEnabled = false;
  let realtimeAdminDefault: string | null = null;
  try {
    const [catalog, settings] = await Promise.all([
      cachedBuildModelCatalog(),
      cachedGetSettings(),
    ]);
    const allowed = fresh?.allowedModels ?? null;
    const visible = (id: string) => allowed === null || allowed.includes(id);
    realtimeModels = catalog.models
      .filter((model) => model.kind === "chat" && !model.planId && visible(model.id))
      .map((model) => ({ id: model.id, label: model.displayName }));
    realtimeEnabled = settings.realtimeEnabled === true;
    realtimeAdminDefault = settings.realtimeDefaultModel ?? null;
  } catch {
    // The settings card still renders with an empty model list.
  }

  const realtimeMeta =
    fresh?.realtimeModel?.trim() ||
    (realtimeAdminDefault
      ? t("settings.realtime.followDefaultNamed", { model: realtimeAdminDefault })
      : t("settings.realtime.followDefault"));

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("settings.title")}</SectionPageLayout.Title>
      {/* No description: the folded cards below are the settings, and each one
          is titled; the header already carries the current value. */}
      <SectionPageLayout.Content>
        {/* Same rhythm as the admin settings page: a responsive grid of
            folded cards, each opening to one form. */}
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <CollapsibleCard title={t("settings.profile.title")} meta={displayName} keepMounted>
            <DisplayNameForm
              initialDisplayName={displayName}
              username={user.username}
            />
          </CollapsibleCard>
          <CollapsibleCard
            title={t("settings.timezone.title")}
            meta={t(timezoneLabelKey(timezone))}
            keepMounted
          >
            <TimezoneForm initialTimezone={timezone} />
          </CollapsibleCard>
          <CollapsibleCard
            title={t("settings.realtime.title")}
            meta={realtimeMeta}
            keepMounted
          >
            <RealtimeModelForm
              models={realtimeModels}
              current={fresh?.realtimeModel ?? null}
              adminDefault={realtimeAdminDefault}
              enabled={realtimeEnabled}
            />
          </CollapsibleCard>
          <CollapsibleCard title={t("settings.password.title")} keepMounted>
            <ChangePasswordForm />
          </CollapsibleCard>
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
