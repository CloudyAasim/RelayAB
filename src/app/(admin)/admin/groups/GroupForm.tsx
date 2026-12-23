"use client";

import { useState } from "react";
import { Input, Textarea } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { GrantChecklist } from "@/components/admin/GrantChecklist";
import { ModelAccessField } from "@/components/models/ModelAccessField";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import type { ModelGroup } from "@/lib/admin/model-groups";
import type { UserGroup } from "@/lib/db/types";
import { Layers, ListChecks, Package, Search, Server } from "lucide-react";

interface SearchServiceOption {
  serviceId: string;
  name: string;
  kind: string;
}

interface PlanOption {
  id: string;
  name: string;
  kind: string;
}

interface GroupFormProps {
  /** Present → edit; absent → create. */
  group?: UserGroup;
  memberCount?: number;
  modelGroups: ModelGroup[];
  searchServices: SearchServiceOption[];
  plans: PlanOption[];
  onClose: () => void;
  onSaved: () => void;
}

/**
 * One group's template: which models, search services and plans its members
 * may reach.
 *
 * The save is the only place where a group and its members are written, and the
 * repository pushes the new scope onto every member in the same transaction.
 * This form therefore never touches accounts itself — it only describes the
 * access they should have. Quota and the key cap are per-account and are not
 * part of a group.
 */
export function GroupForm({
  group,
  memberCount = 0,
  modelGroups,
  searchServices,
  plans,
  onClose,
  onSaved,
}: GroupFormProps) {
  const t = useT();
  const editing = Boolean(group);

  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const [selectedModels, setSelectedModels] = useState<Set<string>>(
    new Set(group?.allowedModels ?? []),
  );
  // `null` = every model; `[]` = none. A new group starts at "none" so that an
  // unticked form cannot create a group that reaches the whole catalogue —
  // "everything" has to be asked for explicitly.
  const [allModels, setAllModels] = useState(group ? group.allowedModels == null : false);
  const [selectedSearch, setSelectedSearch] = useState<Set<string>>(
    new Set(group?.allowedSearchProviders ?? []),
  );
  const [allSearch, setAllSearch] = useState(
    group ? group.allowedSearchProviders == null : false,
  );
  const [selectedPlans, setSelectedPlans] = useState<Set<string>>(
    new Set(group?.allowedPlans ?? []),
  );
  // Local plans are the "其它服务商" entries; they share the allowedPlans
  // grant but are shown in their own section beside subscription plans.
  const subscriptionPlans = plans.filter((plan) => plan.kind !== "local");
  const otherProviders = plans.filter((plan) => plan.kind === "local");
  const allSubscriptionPlansSelected =
    subscriptionPlans.length > 0 &&
    subscriptionPlans.every((plan) => selectedPlans.has(plan.id));
  const allOtherProvidersSelected =
    otherProviders.length > 0 &&
    otherProviders.every((plan) => selectedPlans.has(plan.id));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleModel(model: string) {
    setSelectedModels((prev) => {
      const next = new Set(prev);
      if (next.has(model)) next.delete(model);
      else next.add(model);
      return next;
    });
  }

  function toggleModelGroup(models: string[], select: boolean) {
    setSelectedModels((prev) => {
      const next = new Set(prev);
      for (const model of models) {
        if (select) next.add(model);
        else next.delete(model);
      }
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

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t("admin.groups.form.nameRequired"));
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch(
        editing ? `/api/admin/groups/${group!.id}` : "/api/admin/groups",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: trimmedName,
            description: description.trim() || null,
            // "All" travels as null and must be ticked on purpose; an empty
            // array is a real answer too — it means "none".
            allowedModels: allModels ? null : Array.from(selectedModels),
            allowedSearchProviders: allSearch ? null : Array.from(selectedSearch),
            allowedPlans: Array.from(selectedPlans),
          }),
        },
      );
      const data = (await res.json().catch(() => null)) as
        | { ok: boolean; error?: { code?: string; message?: string } }
        | null;
      if (!data?.ok) {
        setError(
          apiErrorMessage(t, data?.error?.code, data?.error?.message ?? t("common.failed")),
        );
        return;
      }
      onSaved();
    } catch {
      setError(t("common.networkError"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {/* ---- Identity ---- */}
      <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          <Layers className="h-4 w-4 text-muted-foreground" />
          {t("admin.groups.form.identity")}
        </div>
        <Input
          label={t("admin.groups.form.name")}
          required
          maxLength={64}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
        />
        <Textarea
          label={t("admin.groups.form.description")}
          maxLength={500}
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        {editing && memberCount > 0 && (
          <p className="text-xs text-muted-foreground">
            {t("admin.groups.form.propagate", { count: memberCount })}
          </p>
        )}
      </section>

      {/* ---- Models ---- */}
      <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <ListChecks className="h-4 w-4 text-muted-foreground" />
            {t("admin.users.allocation.modelsTitle")}
          </div>
          <label className="flex items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={allModels}
              onChange={(e) => setAllModels(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-input text-primary focus:ring-ring"
            />
            {t("admin.users.allocation.allModelsToggle")}
          </label>
        </div>
        <ModelAccessField
          modelGroups={modelGroups}
          selected={selectedModels}
          allModels={allModels}
          onToggleModel={toggleModel}
          onToggleGroup={toggleModelGroup}
        />
      </section>

      {/* ---- Search ---- */}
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
              onChange={(e) => setAllSearch(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-input text-primary focus:ring-ring"
            />
            {t("admin.users.allocation.allSearchServicesToggle")}
          </label>
        </div>
        {allSearch ? null : searchServices.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t("admin.users.allocation.noSearchServicesConfigured")}
          </p>
        ) : (
          <GrantChecklist
            options={searchServices.map((service) => ({
              id: service.serviceId,
              label: service.name,
              meta: service.kind,
            }))}
            selected={selectedSearch}
            onToggle={toggleSearch}
          />
        )}
      </section>

      {/* ---- Plans ---- */}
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
                onChange={() =>
                  togglePlanGroup(
                    subscriptionPlans.map((plan) => plan.id),
                    !allSubscriptionPlansSelected,
                  )
                }
                className="h-3.5 w-3.5 rounded border-input text-primary focus:ring-ring"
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
            options={subscriptionPlans.map((plan) => ({ id: plan.id, label: plan.name, meta: plan.kind }))}
            selected={selectedPlans}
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
                onChange={() =>
                  togglePlanGroup(
                    otherProviders.map((plan) => plan.id),
                    !allOtherProvidersSelected,
                  )
                }
                className="h-3.5 w-3.5 rounded border-input text-primary focus:ring-ring"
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
            options={otherProviders.map((plan) => ({ id: plan.id, label: plan.name, meta: plan.kind }))}
            selected={selectedPlans}
            onToggle={togglePlan}
          />
        )}
      </section>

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
          {editing ? t("common.save") : t("admin.groups.create")}
        </Button>
      </div>
    </form>
  );
}
