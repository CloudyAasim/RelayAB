import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { CollapsibleCard } from "@/components/ui/CollapsibleCard";
import { getT } from "@/lib/i18n/server";
import { SectionPageLayout } from "@/components/layouts";
import { ChangePasswordForm } from "./ChangePasswordForm";
import { DisplayNameForm } from "./DisplayNameForm";
import { TimezoneForm } from "./TimezoneForm";
import { cachedGetUserById } from "@/lib/db/data-cache";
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

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("settings.title")}</SectionPageLayout.Title>
      <SectionPageLayout.Content>
        {/* One task per row in a single column: profile, timezone and password
            each keep their own form and feedback without nesting a card. */}
        <div className="space-y-4">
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
          <CollapsibleCard title={t("settings.password.title")} keepMounted>
            <ChangePasswordForm />
          </CollapsibleCard>
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
