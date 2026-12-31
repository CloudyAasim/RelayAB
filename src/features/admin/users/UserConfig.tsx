"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { NumericInput } from "@/components/ui/NumericInput";
import { parseNumberShorthand } from "@/lib/format/number";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { AllowedModelsSummary } from "@/components/models/AllowedModelsSummary";
import { ModelAccessField } from "@/components/models/ModelAccessField";
import { GrantChecklist } from "@/components/admin/GrantChecklist";
import { useLocale, useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";
import { formatCredits, formatNumber } from "@/lib/utils";
import type { Locale } from "@/lib/i18n/dict";
import { CREDIT_SCALE } from "@/lib/quota/credits";
import { formatUserIdentity } from "@/lib/user-identity";
import type { ModelGroup } from "@/lib/admin/model-groups";
import type { PublicUser, UserGroup } from "@/lib/db/types";
import { Layers, ListChecks, Package, Pencil, Search, Server, Wallet } from "lucide-react";

/** A search service the administrator can grant to an account. */
export interface SearchServiceOption {
  /** The client-visible name a caller uses to select it. */
  serviceId: string;
  /** The operator's own label, shown to the administrator. */
  name: string;
  /** The vendor it talks to. */
  kind: string;
}

/** A subscription plan the administrator can grant to an account. */
export interface PlanOption {
  /** The id a plan key is bound to; the key, not the URL, selects the plan. */
  id: string;
  /** The operator's own label, shown to the administrator. */
  name: string;
  /** The vendor account behind it. */
  kind: string;
}

/**
 * Format an amount in the unit the account is denominated in.
 *
 * The unit word comes from the surrounding template, but the compact ladder
 * (万/亿 vs K/M/B/T) is the reader's, so it has to follow the locale.
 */
function amount(type: PublicUser["quotaType"], n: number, locale: Locale): string {
  return type === "tokens" ? formatNumber(n, locale) : formatCredits(n, locale);
}

/**
 * The account's quota pool, on one line.
 *
 * Identity used to live in the users table and the quota in a card grid below
 * it, so one account's settings were two modals on two halves of a page. The
 * pool and its consumption are now columns of that same row.
 */
export function UserPoolSummary({ user }: { user: PublicUser }) {
  const t = useT();
  const locale = useLocale();

  if (user.quotaLimit === 0) {
    return <span className="text-muted-foreground">{t("admin.users.allocation.noPool")}</span>;
  }

  const remaining = Math.max(0, user.quotaLimit - user.quotaUsed);
  const usedPct = Math.min(100, Math.round((user.quotaUsed / user.quotaLimit) * 100));

  // Two rows, not four numbers: the total on its own line, then a bar and the
  // consume/left pair beside it. The old block printed the total three times
  // (as the pool, as the denominator, and again inside "remaining"), which read
  // as a paragraph in a column that only needs to answer "is this pool healthy".
  return (
    <div>
      <div className="whitespace-nowrap text-sm">
        {t("admin.users.allocation.poolValue", {
          amount: amount(user.quotaType, user.quotaLimit, locale),
          unit: user.quotaType === "tokens" ? "tokens" : t("admin.keys.create.quotaType.credits"),
        })}
      </div>
      <div className="mt-1 flex items-center gap-2">
        <ProgressBar
          pct={usedPct}
          tone={usedPct >= 90 ? "danger" : "primary"}
          label={`${usedPct}%`}
          className="w-12 shrink-0"
        />
        <span className="whitespace-nowrap text-xs text-muted-foreground">
          {t("admin.users.allocation.poolUsage", {
            used: amount(user.quotaType, user.quotaUsed, locale),
            remaining: amount(user.quotaType, remaining, locale),
          })}
        </span>
      </div>
    </div>
  );
}

/** The row's 「配置」 button: identity, pool, models and key cap in one modal. */
export function UserConfigButton({
  user,
  modelGroups,
  searchServices,
  plans,
  groups,
}: {
  user: PublicUser;
  modelGroups: ModelGroup[];
  searchServices: SearchServiceOption[];
  plans: PlanOption[];
  groups: UserGroup[];
}) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* Same pencil as the groups table's edit action: an icon-only button
          reads the same across every admin list, and the row already ends in
          an icon menu — a labelled button just made this cell twice as wide. */}
      <Button
        size="icon"
        variant="ghost"
        aria-label={t("admin.users.config.open")}
        title={t("admin.users.config.open")}
        onClick={() => setOpen(true)}
      >
        <Pencil className="h-4 w-4" />
      </Button>
      {open && (
        <UserConfigModal
          user={user}
          modelGroups={modelGroups}
          searchServices={searchServices}
          plans={plans}
          groups={groups}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      )}
    </>
  );
}

function UserConfigModal({
  user,
  modelGroups,
  searchServices,
  plans,
  groups,
  onClose,
  onSaved,
}: {
  user: PublicUser;
  modelGroups: ModelGroup[];
  searchServices: SearchServiceOption[];
  plans: PlanOption[];
  groups: UserGroup[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [displayName, setDisplayName] = useState(user.displayName);
  const [role, setRole] = useState<"admin" | "user">(user.role);
  const [quotaType, setQuotaType] = useState<"credits" | "tokens">(user.quotaType);
  // quotaLimit is stored in units; convert to credits for form display
  const [quotaLimit, setQuotaLimit] = useState(
    user.quotaType === "credits"
      ? String(user.quotaLimit / CREDIT_SCALE)
      : String(user.quotaLimit)
  );
  const [resetUsage, setResetUsage] = useState(false);
  const [selectedModels, setSelectedModels] = useState<Set<string>>(
    new Set(user.allowedModels ?? []),
  );
  // "Every model" is stored as `null`; `[]` is the opposite — none at all —
  // so an empty selection stays a deliberate empty selection on screen.
  const [allModels, setAllModels] = useState(user.allowedModels === null);
  // Same semantics as the model list: `null` = every service, `[]` = none.
  const [selectedSearch, setSelectedSearch] = useState<Set<string>>(
    new Set(user.allowedSearchProviders ?? []),
  );
  const [allSearch, setAllSearch] = useState(user.allowedSearchProviders === null);
  // Plans do not follow the models' shape: an empty array means "no plans at
  // all", because a plan is a paid upstream account that is handed out one at a
  // time. There is therefore no "every plan" shortcut — the empty array is the
  // default and it grants nothing.
  const [selectedPlans, setSelectedPlans] = useState<Set<string>>(
    new Set(user.allowedPlans),
  );
  const [maxActiveKeys, setMaxActiveKeys] = useState(String(user.maxActiveKeys));
  // Empty string = ungrouped. An account is never "implicitly default": the
  // default group is applied at creation, and after that the link is explicit.
  const [groupValue, setGroupValue] = useState(user.groupId ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]> | null>(null);

  const grouped = groupValue !== "";
  const activeGroup = groups.find((group) => group.id === groupValue) ?? null;
  // Local plans are the "其它服务商" entries; they share `allowedPlans` in the
  // database but are listed apart from subscription plans so the two kinds of
  // access are not presented as the same thing.
  const subscriptionPlans = plans.filter((plan) => plan.kind !== "local");
  const otherProviders = plans.filter((plan) => plan.kind === "local");
  const allSubscriptionPlansSelected =
    subscriptionPlans.length > 0 &&
    subscriptionPlans.every((plan) => selectedPlans.has(plan.id));
  const allOtherProvidersSelected =
    otherProviders.length > 0 &&
    otherProviders.every((plan) => selectedPlans.has(plan.id));

  const usedLabel =
    user.quotaType === "tokens"
      ? formatNumber(user.quotaUsed, locale)
      : formatCredits(user.quotaUsed, locale);

  function toggleModel(model: string) {
    setSelectedModels((prev) => {
      const next = new Set(prev);
      if (next.has(model)) next.delete(model);
      else next.add(model);
      return next;
    });
  }

  function toggleSearch(serviceId: string) {
    setSelectedSearch((prev) => {
      const next = new Set(prev);
      if (next.has(serviceId)) next.delete(serviceId);
      else next.add(serviceId);
      return next;
    });
  }

  function togglePlan(planId: string) {
    setSelectedPlans((prev) => {
      const next = new Set(prev);
      if (next.has(planId)) next.delete(planId);
      else next.add(planId);
      return next;
    });
  }

  function togglePlanGroup(planIds: string[], select: boolean) {
    setSelectedPlans((prev) => {
      const next = new Set(prev);
      for (const planId of planIds) {
        if (select) next.add(planId);
        else next.delete(planId);
      }
      return next;
    });
  }

  /** Select or clear every model in one group. */
  function toggleModelGroup(models: string[], selected: boolean) {
    setSelectedModels((prev) => {
      const next = new Set(prev);
      for (const model of models) {
        if (selected) next.add(model);
        else next.delete(model);
      }
      return next;
    });
  }

  /**
   * Show the selected group's access scope in the controls.
   *
   * Only models, search services and plans come from a group; quota and the
   * key cap stay the account's own and are left untouched on switch. While
   * grouped the three access controls are read-only and the server ignores
   * whatever they hold, but leaving an old set of values on screen would make
   * the group look like it grants something it does not. Switching back to
   * "no group" keeps those values, which is what the account keeps when detached.
   */
  function chooseGroup(nextId: string) {
    setGroupValue(nextId);
    const group = groups.find((row) => row.id === nextId);
    if (!group) return;
    setSelectedModels(new Set(group.allowedModels ?? []));
    setAllModels(group.allowedModels === null);
    setSelectedSearch(new Set(group.allowedSearchProviders ?? []));
    setAllSearch(group.allowedSearchProviders === null);
    setSelectedPlans(new Set(group.allowedPlans));
  }

  function fieldError(field: string): string | undefined {
    return fieldErrors?.[field]?.[0];
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setError(t("settings.displayName.errorEmpty"));
      return;
    }
    setSaving(true);
    setError(null);
    setFieldErrors(null);
    try {
      await adminApi.users.update(user.id, {
        displayName: trimmedName,
        role,
        // Null detaches the account; an id attaches it and makes the group
        // the source of truth for the three access fields below. Quota and
        // the key cap are still sent and saved from this form regardless.
        groupId: groupValue === "" ? null : groupValue,
        quotaType,
        // The box holds the number in the unit currently selected above it,
        // so the conversion has to follow that unit — not the stored one.
        quotaLimit: quotaType === "credits"
          ? Math.round(Number(quotaLimit) * CREDIT_SCALE)
          : Number(quotaLimit),
        ...(resetUsage ? { quotaUsed: 0 } : {}),
        // "All" travels as null — an empty array would mean "none".
        allowedModels: allModels ? null : Array.from(selectedModels),
        allowedSearchProviders: allSearch ? null : Array.from(selectedSearch),
        allowedPlans: Array.from(selectedPlans),
        maxActiveKeys: Number(maxActiveKeys),
      });
      onSaved();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(apiErrorMessage(t, err.code, err.message));
        setFieldErrors(err.fieldErrors ?? null);
      } else {
        setError(t("common.networkError"));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={true} onOpenChange={(o) => { if (!o) (onClose)(); }}>
      <ModalContent wide>
        <ModalHeader>
          <ModalTitle>{`${t("admin.users.config.title")} · ${formatUserIdentity(user.username, user.displayName)}`}</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <form onSubmit={onSubmit} className="space-y-4">
            {/* ---- Identity ---- */}
            <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                <Pencil className="h-4 w-4 text-muted-foreground" />
                {t("admin.users.config.identity")}
              </div>
              <Input
                label={t("settings.displayName.label")}
                hint={t("settings.displayName.usernameHint", { username: user.username })}
                error={fieldError("displayName")}
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  setError(null);
                }}
                maxLength={64}
              />
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-foreground">
                  {t("admin.users.create.role")}
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as "admin" | "user")}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="user">{t("admin.users.role.user")}</option>
                  <option value="admin">{t("admin.users.role.admin")}</option>
                </select>
              </div>
            </section>

            {/* ---- Group ---- */}
            <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                <Layers className="h-4 w-4 text-muted-foreground" />
                {t("admin.users.config.group")}
              </div>
              <select
                value={groupValue}
                onChange={(e) => chooseGroup(e.target.value)}
                aria-label={t("admin.users.config.group")}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">{t("admin.users.config.groupNone")}</option>
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </select>
              {grouped && activeGroup && (
                <p className="text-xs text-muted-foreground">
                  {t("admin.users.config.groupProvided", { name: activeGroup.name })}
                </p>
              )}
            </section>

            {/* ---- Credit pool ---- */}
            <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                <Wallet className="h-4 w-4 text-muted-foreground" />
                {t("admin.users.allocation.quota")}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-foreground">
                    {t("admin.users.allocation.quotaType")}
                  </label>
                  <select
                    value={quotaType}
                    onChange={(e) => setQuotaType(e.target.value as "credits" | "tokens")}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    <option value="credits">{t("admin.keys.create.quotaType.credits")}</option>
                    <option value="tokens">{t("admin.keys.create.quotaType.tokens")}</option>
                  </select>
                </div>

                <NumericInput
                  label={t("admin.users.allocation.quotaLimit")}
                  required
                  error={fieldError("quotaLimit")}
                  value={parseNumberShorthand(quotaLimit) ?? 0}
                  onChange={(value) => setQuotaLimit(String(value ?? 0))}
                />
              </div>

              {/* Quick top-up: "give them more" is the common action, and it
                  shouldn't require recomputing and retyping the total. */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  {t("admin.users.allocation.quickTopUp")}
                </span>
                {[100, 500, 1000].map((n) => (
                  <Button
                    key={n}
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setQuotaLimit(String((Number(quotaLimit) || 0) + n))}
                  >
                    +{n}
                  </Button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                <span className="text-muted-foreground">
                  {t("admin.users.allocation.consumedSoFar", { used: usedLabel })}
                </span>
                <label className="flex items-center gap-2 text-foreground">
                  <input
                    type="checkbox"
                    checked={resetUsage}
                    onChange={(e) => setResetUsage(e.target.checked)}
                    className="h-4 w-4 rounded border-input text-primary focus:ring-ring"
                  />
                  {t("admin.users.allocation.resetUsage")}
                </label>
              </div>
            </section>

            {/* ---- Model access ---- */}
            <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <ListChecks className="h-4 w-4 text-muted-foreground" />
                  {t("admin.users.allocation.modelsTitle")}
                </div>
                {!grouped && (
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={allModels}
                      onChange={(e) => setAllModels(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-input text-primary focus:ring-ring"
                    />
                    {t("admin.users.allocation.allModelsToggle")}
                  </label>
                )}
              </div>

              {/* While grouped the picker would be dead UI — the group supplies the
                  list and the server ignores edits to it — so the section shows the
                  same read-only summary the users table renders instead. */}
              {grouped ? (
                <AllowedModelsSummary
                  allowedModels={allModels ? null : Array.from(selectedModels)}
                  groups={modelGroups}
                />
              ) : (
                <ModelAccessField
                  modelGroups={modelGroups}
                  selected={selectedModels}
                  allModels={allModels}
                  onToggleModel={toggleModel}
                  onToggleGroup={toggleModelGroup}
                />
              )}
            </section>

            {/* ---- Search access ---- */}
            <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <Search className="h-4 w-4 text-muted-foreground" />
                  {t("admin.users.allocation.searchTitle")}
                </div>
                <label className="flex items-center gap-2 text-xs text-foreground">
                  <input
                    type="checkbox"
                    checked={allSearch}
                    disabled={grouped}
                    onChange={(e) => setAllSearch(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-input text-primary focus:ring-ring disabled:opacity-50"
                  />
                  {t("admin.users.allocation.allSearchServicesToggle")}
                </label>
              </div>

              {allSearch ? null : searchServices.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {t("admin.users.allocation.noSearchServicesConfigured")}
                </p>
              ) : (
                /*
                 * The label is the service's name, because that is what the account
                 * sees in its own picker — granting a row by an id it never sees
                 * would make the two lists unreadable side by side.
                 */
                <GrantChecklist
                  options={searchServices.map((service) => ({
                    id: service.serviceId,
                    label: service.name,
                    meta: service.kind,
                  }))}
                  selected={selectedSearch}
                  disabled={grouped}
                  onToggle={toggleSearch}
                />
              )}
            </section>

            {/* ---- Plan access ---- */}
            <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <Package className="h-4 w-4 text-muted-foreground" />
                  {t("admin.users.allocation.plansTitle")}
                </div>
                {subscriptionPlans.length > 0 && (
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={allSubscriptionPlansSelected}
                      disabled={grouped}
                      onChange={() =>
                        togglePlanGroup(
                          subscriptionPlans.map((plan) => plan.id),
                          !allSubscriptionPlansSelected,
                        )
                      }
                      className="h-3.5 w-3.5 rounded border-input text-primary focus:ring-ring disabled:opacity-50"
                    />
                    {t("admin.users.allocation.selectAll")}
                  </label>
                )}
              </div>

              {subscriptionPlans.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {t("admin.users.allocation.noPlansConfigured")}
                </p>
              ) : allSubscriptionPlansSelected ? null : (
                <GrantChecklist
                  options={subscriptionPlans.map((plan) => ({
                    id: plan.id,
                    label: plan.name,
                    meta: plan.kind,
                  }))}
                  selected={selectedPlans}
                  disabled={grouped}
                  onToggle={togglePlan}
                />
              )}
            </section>

            {/* ---- Other providers (local plans) ---- */}
            <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <Server className="h-4 w-4 text-muted-foreground" />
                  {t("admin.users.allocation.othersTitle")}
                </div>
                {otherProviders.length > 0 && (
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={allOtherProvidersSelected}
                      disabled={grouped}
                      onChange={() =>
                        togglePlanGroup(
                          otherProviders.map((plan) => plan.id),
                          !allOtherProvidersSelected,
                        )
                      }
                      className="h-3.5 w-3.5 rounded border-input text-primary focus:ring-ring disabled:opacity-50"
                    />
                    {t("admin.users.allocation.selectAll")}
                  </label>
                )}
              </div>

              {otherProviders.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {t("admin.users.allocation.noOthersConfigured")}
                </p>
              ) : allOtherProvidersSelected ? null : (
                <GrantChecklist
                  options={otherProviders.map((plan) => ({
                    id: plan.id,
                    label: plan.name,
                    meta: plan.kind,
                  }))}
                  selected={selectedPlans}
                  disabled={grouped}
                  onToggle={togglePlan}
                />
              )}
            </section>
            <NumericInput
              integer
              label={t("admin.users.allocation.maxActiveKeysLabel")}
              required
              error={fieldError("maxActiveKeys")}
              value={parseNumberShorthand(maxActiveKeys) ?? 0}
              onChange={(value) => setMaxActiveKeys(String(value ?? 0))}
              labelHint={t("admin.users.allocation.maxActiveKeysCapHint")}
            />

            {error && (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" loading={saving}>
                {t("common.save")}
              </Button>
            </div>
          </form>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}