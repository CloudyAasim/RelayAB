import { redirect } from "next/navigation";
export const dynamic = "force-dynamic";
import { getCurrentUser } from "@/lib/auth/session";
import { listUsers } from "@/lib/db/users";
import { listProviders } from "@/lib/db/providers";
import { listMediaProviders } from "@/lib/db/media-providers";
import { listSearchProviders } from "@/lib/db/search-providers";
import { listPlans } from "@/lib/db/plans";
import { getDefaultGroupId, listGroups } from "@/lib/db/groups";
import { toPublicUser } from "@/lib/db/types";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import {
  Table,
  THead,
  TBody,
  TR,
  TH,
  TD,
  EmptyState,
} from "@/components/ui/Table";
import { DataTable } from "@/components/shared/DataTable";
import { MobileRowDetail, DetailItem } from "@/components/shared/MobileRowDetail";
import { formatDate } from "@/lib/utils";
import { timezoneToIana } from "@/lib/timezone";
import { getT } from "@/lib/i18n/server";
import { AccountsShell } from "@/components/admin/AccountsShell";
import { CreateUserButton } from "@/features/admin/users/CreateUserButton";
import { UserActions } from "@/features/admin/users/UserActions";
import { UserConfigButton, UserPoolSummary } from "@/features/admin/users/UserConfig";
import { groupModelsByKind } from "@/lib/admin/model-groups";
import { AllowedModelsSummary } from "@/components/models/AllowedModelsSummary";
import { Users as UsersIcon } from "lucide-react";

export default async function UsersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const timeZone = timezoneToIana(user.timezone);

  const { t } = await getT();
  const [
    { users },
    providers,
    mediaProviders,
    searchProviders,
    plans,
    groups,
    defaultGroupId,
  ] = await Promise.all([
    listUsers({ limit: 200 }),
    listProviders({ enabledOnly: true }),
    listMediaProviders({ enabledOnly: true }),
    listSearchProviders({ enabledOnly: true }),
    listPlans({ enabledOnly: true }),
    listGroups(),
    getDefaultGroupId(),
  ]);

  // The table needs the name, not the id; the groups page owns the full rows.
  const groupNameById = new Map(groups.map((group) => [group.id, group.name]));

  // Media models are authorized through the same per-account whitelist, so
  // they have to appear in the picker — otherwise an image model could never
  // be granted to a user.
  //
  // The picker groups them by kind (text, image, video, speech, music), so the
  // page hands it groups rather than one flat alphabet.
  const modelGroups = groupModelsByKind(providers, mediaProviders);

  /**
   * The search services an account can be granted.
   *
   * A row without a client-visible name cannot be named by a client, so it is
   * not a grantable choice — offering it would put a checkbox in the form whose
   * tick nothing downstream could honour. Disabled rows are excluded the same
   * way: the catalogue already refuses to list them, and granting one would be
   * a promise that stops holding the moment it is switched off.
   */
  const searchServices = searchProviders
    .filter((row) => row.serviceId.trim() !== "")
    .map((row) => ({ serviceId: row.serviceId, name: row.name, kind: row.kind }));

  /**
   * The plans an account can be granted.
   *
   * Only enabled plans are offered: a disabled plan already refuses traffic, so
   * granting one would be a promise the catalogue does not keep. The id is what
   * the proxy matches on (`allowedPlans` holds ids, not names), and `kind` lets
   * the picker show what sort of account is behind each row.
   */
  const planOptions = plans.map((p) => ({ id: p.id, name: p.name, kind: p.kind }));

  const publicUsers = users.map(toPublicUser);

  return (
    <AccountsShell
      active="users"
      // No description: the table's own column headers and the row actions
      // say what this page is for.
      actions={<CreateUserButton groups={groups} defaultGroupId={defaultGroupId} />}
    >
      {/*
        One table, not a table plus a card grid.

        The page used to list every account twice — identity in the table,
        quota allocation in cards below it — so "change this person's pool
        and their display name" was two modals on two halves of one page. The
        allocation is now columns of the same row, and one modal holds every
        per-account setting.
      */}
      <Card data-users-table padded={false} className="overflow-hidden">
        {publicUsers.length === 0 ? (
          <div className="p-4 sm:p-6">
            <EmptyState
              icon={<UsersIcon className="h-5 w-5" />}
              title={t("admin.users.empty.title")}
            />
          </div>
        ) : (
          <DataTable bare className="admin-stack">
            <THead>
              <TR>
                <TH>{t("admin.users.create.username")}</TH>
                <TH>{t("admin.users.create.role")}</TH>
                <TH>{t("admin.users.group.column")}</TH>
                <TH>{t("admin.users.allocation.quota")}</TH>
                <TH>{t("admin.users.allocation.models")}</TH>
                <TH className="hidden xl:table-cell">
                  {t("admin.users.allocation.maxActiveKeys")}
                </TH>
                <TH className="hidden lg:table-cell">{t("dashboard.table.time")}</TH>
                {/* Two 36px icon buttons and the 4px gap between them: `w-20`
                    is the column they actually need, not the `w-44` the
                    labelled config button used to demand. */}
                <TH className="w-20">{t("common.actions")}</TH>
              </TR>
            </THead>
            <TBody>
              {publicUsers.map((u) => (
                <TR key={u.id}>
                  <TD data-role="name">
                    <div className="font-medium">{u.username}</div>
                    {/* The panel writes the username into the display-name
                        field on creation, so most rows would print the same
                        string twice. Only the alias that carries information
                        earns a second line. */}
                    {u.displayName && u.displayName !== u.username ? (
                      <div className="text-xs text-muted-foreground">{u.displayName}</div>
                    ) : null}
                  </TD>
                  <TD data-role="status">
                    <Badge tone={u.role === "admin" ? "primary" : "neutral"}>
                      {u.role === "admin"
                        ? t("admin.users.role.admin")
                        : t("admin.users.role.user")}
                    </Badge>
                  </TD>
                  <TD data-secondary className="hidden whitespace-nowrap md:table-cell">
                    {u.groupId ? (
                      (groupNameById.get(u.groupId) ?? (
                        <span className="text-muted-foreground">
                          {t("admin.users.group.unknown")}
                        </span>
                      ))
                    ) : (
                      <span className="text-muted-foreground">
                        {t("admin.users.group.none")}
                      </span>
                    )}
                  </TD>
                  <TD data-secondary className="hidden md:table-cell">
                    <UserPoolSummary user={u} />
                  </TD>
                  {/* One line: the summary is a count plus a chevron, and a
                      narrow column used to break 「全部模型」 across two rows. */}
                  <TD data-secondary className="hidden whitespace-nowrap md:table-cell">
                    <AllowedModelsSummary allowedModels={u.allowedModels} groups={modelGroups} />
                  </TD>
                  <TD data-secondary className="hidden whitespace-nowrap text-muted-foreground xl:table-cell">
                    {u.maxActiveKeys > 0
                      ? u.maxActiveKeys
                      : t("admin.users.allocation.uncapped")}
                  </TD>
                  <TD data-secondary className="hidden whitespace-nowrap text-muted-foreground lg:table-cell">
                    {formatDate(u.createdAt, timeZone)}
                  </TD>
                  <TD className="" data-role="actions">
                    <div className="flex items-center gap-1">
                      <UserConfigButton
                        user={u}
                        modelGroups={modelGroups}
                        searchServices={searchServices}
                        plans={planOptions}
                        groups={groups}
                      />
                      <UserActions user={u} />
                    </div>
                  </TD>
                  <MobileRowDetail>
                    <DetailItem label={t("admin.users.create.group")}>{u.groupId ? (groupNameById.get(u.groupId) ?? t("admin.users.group.unknown")) : t("admin.users.group.none")}</DetailItem>
                    <DetailItem label={t("admin.users.createdAt")}>{formatDate(u.createdAt, timeZone)}</DetailItem>
                    <DetailItem label={t("admin.users.allocation.quota")}><UserPoolSummary user={u} /></DetailItem>
                    <DetailItem label={t("admin.users.allocation.models")}><AllowedModelsSummary allowedModels={u.allowedModels} groups={modelGroups} /></DetailItem>
                    <DetailItem label={t("admin.users.allocation.maxActiveKeys")}>{u.maxActiveKeys > 0 ? u.maxActiveKeys : t("admin.users.allocation.uncapped")}</DetailItem>
                  </MobileRowDetail>
                </TR>
              ))}
            </TBody>
          </DataTable>
        )}
      </Card>
    </AccountsShell>
  );
}
