import { redirect } from "next/navigation";
export const dynamic = "force-dynamic";

import { getCurrentUser } from "@/lib/auth/session";
import { getDefaultGroupId, groupMemberCounts, listGroups } from "@/lib/db/groups";
import { listProviders } from "@/lib/db/providers";
import { listMediaProviders } from "@/lib/db/media-providers";
import { listSearchProviders } from "@/lib/db/search-providers";
import { listPlans } from "@/lib/db/plans";
import { getT } from "@/lib/i18n/server";
import { SectionPageLayout } from "@/components/layouts";
import { groupModelsByKind } from "@/lib/admin/model-groups";
import { CreateGroupButton } from "./CreateGroupButton";
import { GroupsList } from "./GroupsList";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("admin.groups.title") };
}

/**
 * Groups are access-scope templates: one place to describe the allowed models,
 * search services and plans, then one assignment per account. Quota and the key
 * cap belong to the account itself.
 *
 * The catalogue is loaded on the server for the same reason the users page does
 * it — the picker needs the real provider models, not a client-side guess.
 */
export default async function GroupsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const { t } = await getT();
  const [
    groups,
    counts,
    defaultGroupId,
    providers,
    mediaProviders,
    searchProviders,
    plans,
  ] = await Promise.all([
    listGroups(),
    groupMemberCounts(),
    getDefaultGroupId(),
    listProviders({ enabledOnly: true }),
    listMediaProviders({ enabledOnly: true }),
    listSearchProviders({ enabledOnly: true }),
    listPlans({ enabledOnly: true }),
  ]);

  const modelGroups = groupModelsByKind(providers, mediaProviders);
  const searchServices = searchProviders
    .filter((row) => row.serviceId.trim() !== "")
    .map((row) => ({ serviceId: row.serviceId, name: row.name, kind: row.kind }));
  const planOptions = plans.map((plan) => ({
    id: plan.id,
    name: plan.name,
    kind: plan.kind,
  }));
  const rows = groups.map((group) => ({
    ...group,
    memberCount: counts.get(group.id) ?? 0,
  }));

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("admin.groups.title")}</SectionPageLayout.Title>
      <SectionPageLayout.Description>
        {t("admin.groups.description")}
      </SectionPageLayout.Description>
      <SectionPageLayout.Actions>
        <CreateGroupButton
          modelGroups={modelGroups}
          searchServices={searchServices}
          plans={planOptions}
        />
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <GroupsList
          groups={rows}
          defaultGroupId={defaultGroupId}
          modelGroups={modelGroups}
          searchServices={searchServices}
          plans={planOptions}
        />
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
