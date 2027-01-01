import { redirect } from "next/navigation";
import { Sparkles } from "lucide-react";

import { getCurrentUser } from "@/lib/auth/session";
import { cachedGetUserById, cachedListApiKeysByUser } from "@/lib/db/data-cache";
import { listProviders } from "@/lib/db/providers";
import { listMediaProviders } from "@/lib/db/media-providers";
import { listPlans } from "@/lib/db/plans";
import { isLocalPlan } from "@/lib/plans/types";
import { keyStatus } from "@/lib/keys/status";
import { getAssistantCredential, getAssistantPromptPrefs } from "@/lib/db/assistant-keys";
import { ASSISTANT_KEY_LABEL, assistantKeyLabel } from "@/lib/assistant-key-label";
import { timezoneToIana } from "@/lib/timezone";
import { formatDate } from "@/lib/utils";
import { getT } from "@/lib/i18n/server";
import { groupModelsByKind, type ModelGroup } from "@/lib/admin/model-groups";
import { KeyStatusBadge } from "@/components/keys/KeyStatusBadge";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/Table";
import { SectionPageLayout } from "@/components/layouts";
import { AllocationSummary } from "../AllocationSummary";
import { AssistantCreateEntry } from "../AssistantCreateEntry";
import { AssistantKeyActions } from "../AssistantKeyActions";
import { CreateKeyButton, type UserAllocation } from "../CreateKeyButton";
import { ExpandableTableRows } from "../ExpandableTableRows";
import { UserKeyActions } from "../UserKeyActions";

export const dynamic = "force-dynamic";

export default async function DashboardKeysPage() {
  const sessionUser = await getCurrentUser();
  if (!sessionUser) redirect("/login");

  const timeZone = timezoneToIana(sessionUser.timezone);

  const [{ t }, fullUser, keyPage, assistantCredential, assistantPromptPrefs, grantedPlans] =
    await Promise.all([
      getT(),
      cachedGetUserById(sessionUser.id),
      cachedListApiKeysByUser(sessionUser.id, 200),
      getAssistantCredential(sessionUser.id),
      getAssistantPromptPrefs(sessionUser.id),
      listPlans({ enabledOnly: true }),
    ]);

  const hasPlans = grantedPlans.some(
    (p) => !isLocalPlan(p) && (fullUser?.allowedPlans ?? []).includes(p.id),
  );
  const keys = keyPage.keys;
  const assistantCredentialUsable = Boolean(
    assistantCredential?.enabled && assistantCredential.key.enabled,
  );
  const assistantPromptSuppressed =
    assistantPromptPrefs.muted || assistantPromptPrefs.closed;

  let modelGroups: ModelGroup[] = [];
  if (fullUser && fullUser.allowedModels !== null && fullUser.allowedModels.length > 0) {
    const [providers, mediaProviders] = await Promise.all([
      listProviders({ enabledOnly: true }),
      listMediaProviders({ enabledOnly: true }),
    ]);
    modelGroups = groupModelsByKind(providers, mediaProviders);
  }

  const allocation: UserAllocation | null = fullUser
    ? {
        maxActiveKeys: fullUser.maxActiveKeys,
        activeKeyCount: keys.filter((k) => k.enabled).length,
        allowedModels: fullUser.allowedModels,
      }
    : null;

  const sortedKeys = [...keys].sort((a, b) => {
    const live = (k: typeof a) => (keyStatus(k) === "enabled" ? 0 : 1);
    return live(a) - live(b) || (Date.parse(b.lastUsedAt ?? "") || 0) - (Date.parse(a.lastUsedAt ?? "") || 0);
  });
  const assistantRowLabel = assistantKeyLabel(ASSISTANT_KEY_LABEL, t);
  const keyTotal = keys.length + (assistantCredential ? 1 : 0);
  const scopeText = (models: string[]) =>
    models.length > 0 ? models.join(", ") : t("dashboard.table.inheritsAccount");

  return (
    <SectionPageLayout headerInline>
      <SectionPageLayout.Title>
        <span>{t("dashboard.apiKeys.title")}</span>
        <span className="ml-2 font-mono text-sm font-normal tabular-nums text-muted-foreground">
          {keyTotal}
        </span>
      </SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <CreateKeyButton allocation={allocation} />
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div className="space-y-8">
          {fullUser && (
            <AllocationSummary
              quotaType={fullUser.quotaType}
              quotaLimit={fullUser.quotaLimit}
              quotaUsed={fullUser.quotaUsed}
              allowedModels={fullUser.allowedModels}
              modelGroups={modelGroups}
              hasPlans={hasPlans}
            />
          )}
          <section aria-labelledby="dashboard-keys-heading">
            <h3 id="dashboard-keys-heading" className="sr-only">
              {t("dashboard.apiKeys.title")}
            </h3>

            {/* An uncreated credential is not a key: one quiet independent entry,
                not a blank row in the list, and not counted above. */}
            {!assistantCredential && <AssistantCreateEntry />}

            {keys.length === 0 && (
              <p className="mb-3 rounded border border-dashed border-border px-3 py-2.5 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{t("dashboard.apiKeys.empty.title")}</span>
                {" · "}
                {t("dashboard.apiKeys.empty.hint")}
              </p>
            )}

            {/* Phone: a vertical list. Status sits inline beside the name and the
                action is at the row's edge — nothing scrolls sideways and no
                sticky column covers the status. */}
            <ul className="divide-y divide-border rounded-lg border border-border bg-card md:hidden">
              {assistantCredential && (
                <li className="flex items-start justify-between gap-3 px-3 py-3">
                  <div className="min-w-0 flex-1">
                    <span className="inline-flex items-center gap-1 rounded-sm bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
                      <Sparkles className="h-3 w-3" aria-hidden />
                      {assistantRowLabel}
                    </span>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <KeyStatusBadge apiKey={assistantCredential.key} />
                      <span className="break-words text-xs text-muted-foreground">
                        {scopeText(assistantCredential.key.allowedModels)}
                      </span>
                    </div>
                    {!assistantCredentialUsable && !assistantPromptSuppressed && (
                      <p className="mt-1 break-words text-xs text-muted-foreground">
                        {t("dashboard.assistantKey.rowHint")}
                      </p>
                    )}
                  </div>
                  <AssistantKeyActions initialNeeds={!assistantCredentialUsable} />
                </li>
              )}
              {sortedKeys.map((k) => (
                <li key={k.id} className="flex items-start justify-between gap-3 px-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="break-words font-medium text-foreground">{k.label}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <KeyStatusBadge apiKey={k} />
                      <span className="break-words text-xs text-muted-foreground">
                        {scopeText(k.allowedModels)}
                      </span>
                    </div>
                  </div>
                  <UserKeyActions apiKey={k} timeZone={timeZone} />
                </li>
              ))}
            </ul>

            {/* Desktop: the ledger table. */}
            <div className="hidden overflow-x-auto border-y border-border md:block">
              <Table bare className="[&_td]:py-2.5 [&_th]:py-2.5">
                <THead>
                  <TR>
                    <TH className="whitespace-nowrap">{t("admin.keys.create.label")}</TH>
                    <TH className="hidden whitespace-nowrap md:table-cell">{t("dashboard.table.modelScope")}</TH>
                    <TH className="hidden whitespace-nowrap lg:table-cell">{t("dashboard.table.lastUsed")}</TH>
                    <TH className="hidden whitespace-nowrap xl:table-cell">{t("admin.keys.create.expiresAt")}</TH>
                    <TH className="whitespace-nowrap">{t("dashboard.table.status")}</TH>
                    <TH className="whitespace-nowrap">{t("common.actions")}</TH>
                  </TR>
                </THead>
                <TBody>
                  {assistantCredential && (
                    <TR key="assistant" id="assistant-key">
                      <TD className="font-medium">
                        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-sm bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
                          <Sparkles className="h-3 w-3" aria-hidden />
                          {assistantRowLabel}
                        </span>
                        {!assistantCredentialUsable && !assistantPromptSuppressed && (
                          <div className="mt-0.5 text-xs font-normal text-muted-foreground">
                            {t("dashboard.assistantKey.rowHint")}
                          </div>
                        )}
                      </TD>
                      <TD className="hidden text-muted-foreground md:table-cell">
                        {scopeText(assistantCredential.key.allowedModels)}
                      </TD>
                      <TD className="hidden text-muted-foreground lg:table-cell">
                        {formatDate(assistantCredential.key.lastUsedAt, timeZone)}
                      </TD>
                      <TD className="hidden text-muted-foreground xl:table-cell">
                        {formatDate(assistantCredential.key.expiresAt, timeZone)}
                      </TD>
                      <TD>
                        <KeyStatusBadge apiKey={assistantCredential.key} />
                      </TD>
                      <TD>
                        <AssistantKeyActions initialNeeds={!assistantCredentialUsable} />
                      </TD>
                    </TR>
                  )}

                  <ExpandableTableRows
                    rows={sortedKeys.map((k) => (
                      <TR key={k.id}>
                        <TD className="font-medium">{k.label}</TD>
                        <TD className="hidden text-muted-foreground md:table-cell">
                          {scopeText(k.allowedModels)}
                        </TD>
                        <TD className="hidden text-muted-foreground lg:table-cell">
                          {formatDate(k.lastUsedAt, timeZone)}
                        </TD>
                        <TD className="hidden text-muted-foreground xl:table-cell">
                          {formatDate(k.expiresAt, timeZone)}
                        </TD>
                        <TD>
                          <KeyStatusBadge apiKey={k} />
                        </TD>
                        <TD>
                          <UserKeyActions apiKey={k} timeZone={timeZone} />
                        </TD>
                      </TR>
                    ))}
                    initial={2}
                    colSpan={6}
                    moreLabel={t("dashboard.apiKeys.showMore", {
                      count: Math.max(0, keys.length - 2),
                    })}
                    lessLabel={t("dashboard.apiKeys.showLess")}
                  />
                </TBody>
              </Table>
            </div>
          </section>
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}
