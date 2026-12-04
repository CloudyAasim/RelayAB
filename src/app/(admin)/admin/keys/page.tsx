import { redirect } from "next/navigation";
export const dynamic = "force-dynamic";
import { getCurrentUser } from "@/lib/auth/session";
import { listAllApiKeys } from "@/lib/db/keys";
import { ASSISTANT_KEY_LABEL, assistantKeyLabel } from "@/lib/assistant-key-label";
import { listPlans } from "@/lib/db/plans";
import { listUsers } from "@/lib/db/users";
import { Card } from "@/components/ui/Card";
import { KeyStatusBadge } from "@/components/keys/KeyStatusBadge";
import {
  Table,
  THead,
  TBody,
  TR,
  TH,
  TD,
  EmptyState,
} from "@/components/ui/Table";
import { formatNumber, formatDate, formatCredits } from "@/lib/utils";
import { timezoneToIana } from "@/lib/timezone";
import { formatUserIdentity } from "@/lib/user-identity";
import { getT } from "@/lib/i18n/server";
import { SectionPageLayout } from "@/components/layouts";
import { CreateKeyButton } from "./CreateKeyButton";
import { KeyActions } from "./KeyActions";
import { KeyGroup } from "./KeyGroup";
import { KeyRound, Package } from "lucide-react";

export default async function KeysPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const timeZone = timezoneToIana(user.timezone);

  const { t } = await getT();
  const [{ users }, allKeys, plans] = await Promise.all([
    listUsers({ limit: 200 }),
    // Both classes of key live here now, in two sections: an operator revokes a
    // plan key from the same page as any other, and the split keeps them from
    // being read as one list.
    listAllApiKeys(),
    listPlans(),
  ]);
  const keys = allKeys.filter((k) => !k.planId);
  const planKeys = allKeys.filter((k) => k.planId);
  const planNameById = new Map(plans.map((p) => [p.id, p.name]));
  const planGroups = new Map<string, typeof planKeys>();
  for (const key of planKeys) {
    const planId = key.planId as string;
    const bucket = planGroups.get(planId);
    if (bucket) bucket.push(key);
    else planGroups.set(planId, [key]);
  }

  const userLabelById = new Map(
    users.map((u) => [u.id, formatUserIdentity(u.username, u.displayName)]),
  );
  const userById = new Map(users.map((u) => [u.id, u]));

  /**
   * Render the owning account's remaining pool for a key row. Quota is not a
   * property of the key, so showing a per-key number here would be a lie.
   */
  const ownerPoolLabel = (owner: (typeof users)[number] | undefined): string => {
    if (!owner) return "—";
    if (owner.quotaLimit === 0) return t("admin.keys.table.noCredits");
    const remaining = Math.max(0, owner.quotaLimit - owner.quotaUsed);
    return owner.quotaType === "tokens"
      ? `${formatNumber(remaining)} / ${formatNumber(owner.quotaLimit)} tokens`
      : `${formatCredits(remaining)} / ${formatCredits(owner.quotaLimit)}`;
  };

  /**
   * Bucket the keys by owner, then order the buckets.
   *
   * The order follows `users` (username ASC) so two visits list the groups the
   * same way. An owner that list did not return — its key belongs to a user past
   * `listUsers`' 200-row window — is appended instead of dropped: a key that is
   * not shown here cannot be revoked.
   */
  const keysByOwner = new Map<string, typeof keys>();
  for (const key of keys) {
    const bucket = keysByOwner.get(key.userId);
    if (bucket) bucket.push(key);
    else keysByOwner.set(key.userId, [key]);
  }

  const ownerIds: string[] = [];
  for (const u of users) {
    if (keysByOwner.has(u.id)) ownerIds.push(u.id);
  }
  for (const ownerId of keysByOwner.keys()) {
    if (!userById.has(ownerId)) ownerIds.push(ownerId);
  }

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("admin.keys.title")}</SectionPageLayout.Title>
      <SectionPageLayout.Description>{t("admin.keys.description")}</SectionPageLayout.Description>
      <SectionPageLayout.Actions>
        <CreateKeyButton users={users.map((u) => ({ id: u.id, username: u.username, displayName: u.displayName }))} />
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <h2 className="mb-2 text-sm font-medium text-muted-foreground">
          {t("admin.keys.section.keys")}
        </h2>
        <Card padded={false} className="overflow-hidden">
          {keys.length === 0 ? (
            <div className="p-4 sm:p-6">
              <EmptyState
                icon={<KeyRound className="h-5 w-5" />}
                title={t("admin.keys.empty.title")}
              />
            </div>
          ) : (
            /*
              One collapsible group per owner.

              The owner and its balance moved out of the rows and into the group
              header: repeating them on every row of a group whose only job is to
              hold that owner's keys was the same fact twenty times, and it kept
              the table wider than the columns that actually differ per key.
            */
            <div className="divide-y divide-border">
              {ownerIds.map((ownerId) => {
                const owner = userById.get(ownerId);
                // The assistant credential rides at the top of its owner's
                // group, as it does everywhere else the owner's keys are
                // listed. `sort` is stable, so the server's created_at DESC
                // order survives inside each half.
                const groupKeys = [...(keysByOwner.get(ownerId) ?? [])].sort(
                  (a, b) =>
                    Number(b.label === ASSISTANT_KEY_LABEL) -
                    Number(a.label === ASSISTANT_KEY_LABEL),
                );
                return (
                  <KeyGroup
                    key={ownerId}
                    label={userLabelById.get(ownerId) ?? ownerId}
                    meta={ownerPoolLabel(owner)}
                    countLabel={t("admin.keys.groups.keyCount", { count: groupKeys.length })}
                    toggleHint={t("admin.keys.groups.toggle")}
                  >
                    <Table bare>
                      <THead>
                        <TR>
                          <TH>{t("admin.keys.create.label")}</TH>
                          {/* The two quietest columns step aside on a narrow
                              screen: neither is what the operator came to read,
                              and the pattern is the account's own key table's. */}
                          <TH className="hidden xl:table-cell">
                            {t("admin.keys.table.modelScope")}
                          </TH>
                          <TH className="hidden lg:table-cell">
                            {t("admin.keys.create.expiresAt")}
                          </TH>
                          <TH>{t("dashboard.table.status")}</TH>
                          <TH className="w-20 text-right">{t("common.actions")}</TH>
                        </TR>
                      </THead>
                      <TBody>
                        {groupKeys.map((k) => (
                          <TR key={k.id}>
                            <TD className="font-medium">{assistantKeyLabel(k.label, t)}</TD>
                            <TD className="hidden xl:table-cell text-muted-foreground">
                              {k.allowedModels.length > 0
                                ? k.allowedModels.join(", ")
                                : t("dashboard.table.inheritsAccount")}
                            </TD>
                            <TD className="hidden lg:table-cell text-muted-foreground">
                              {formatDate(k.expiresAt, timeZone)}
                            </TD>
                            <TD>
                              {/* The same badge the user's own page draws, so a
                                  key cannot read one way here and another way
                                  there — and so an expired key says so here. */}
                              <KeyStatusBadge apiKey={k} />
                            </TD>
                            <TD className="text-right">
                              <KeyActions apiKey={k} />
                            </TD>
                          </TR>
                        ))}
                      </TBody>
                    </Table>
                  </KeyGroup>
                );
              })}
            </div>
          )}
        </Card>

        <h2 className="mb-2 mt-6 text-sm font-medium text-muted-foreground">
          {t("admin.keys.section.plans")}
        </h2>
        <Card padded={false} className="overflow-hidden">
          {planKeys.length === 0 ? (
            <div className="p-4 sm:p-6">
              <EmptyState
                icon={<Package className="h-5 w-5" />}
                title={t("admin.keys.plans.empty")}
              />
            </div>
          ) : (
            <div className="divide-y divide-border">
              {[...planGroups.entries()].map(([planId, groupKeys]) => (
                <KeyGroup
                  key={planId}
                  label={planNameById.get(planId) ?? planId}
                  // No `meta` here: a plan group has no pool to report, and the
                  // only thing left to put on the right was the key count — the
                  // same number the badge beside the name already shows. Closed,
                  // that repetition was the entire line.
                  countLabel={t("admin.keys.groups.keyCount", { count: groupKeys.length })}
                  toggleHint={t("admin.keys.groups.toggle")}
                >
                  <Table bare>
                    <THead>
                      <TR>
                        <TH>{t("admin.keys.table.owner")}</TH>
                        <TH>{t("admin.keys.create.label")}</TH>
                        <TH>{t("dashboard.table.status")}</TH>
                        <TH className="w-20 text-right">{t("common.actions")}</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {groupKeys.map((k) => (
                        <TR key={k.id}>
                          <TD className="text-muted-foreground">
                            {userLabelById.get(k.userId) ?? k.userId}
                          </TD>
                          <TD>
                            <div className="font-medium">{assistantKeyLabel(k.label, t)}</div>
                            <div className="font-mono text-xs text-muted-foreground">
                              {k.keyPrefix}…
                            </div>
                          </TD>
                          <TD>
                            <KeyStatusBadge apiKey={k} />
                          </TD>
                          <TD className="text-right">
                            <KeyActions apiKey={k} />
                          </TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </KeyGroup>
              ))}
            </div>
          )}
        </Card>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
