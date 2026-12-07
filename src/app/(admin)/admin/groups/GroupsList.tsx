"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { LegacyModal as Modal } from "@/components/ui/Modal";
import { Table, THead, TBody, TR, TH, TD, EmptyState } from "@/components/ui/Table";
import { AllowedModelsSummary } from "@/components/models/AllowedModelsSummary";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import type { TFunction } from "@/lib/i18n/types";
import { formatCredits, formatNumber } from "@/lib/utils";
import type { ModelGroup } from "@/lib/admin/model-groups";
import type { UserGroup } from "@/lib/db/types";
import { Layers, Pencil, Trash2 } from "lucide-react";
import { GroupForm } from "./GroupForm";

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

export interface GroupRow extends UserGroup {
  memberCount: number;
}

interface GroupsListProps {
  groups: GroupRow[];
  defaultGroupId: string | null;
  modelGroups: ModelGroup[];
  searchServices: SearchServiceOption[];
  plans: PlanOption[];
}

/** The group's pool, in the unit it is denominated in. */
function quotaLabel(t: TFunction, group: UserGroup): string {
  if (group.quotaLimit === 0) return t("admin.users.allocation.noPool");
  return group.quotaType === "tokens"
    ? `${formatNumber(group.quotaLimit)} tokens`
    : `${formatCredits(group.quotaLimit)} ${t("admin.keys.create.quotaType.credits")}`;
}

export function GroupsList({
  groups,
  defaultGroupId,
  modelGroups,
  searchServices,
  plans,
}: GroupsListProps) {
  const t = useT();
  const [defaultId, setDefaultId] = useState(defaultGroupId);
  const [savingDefault, setSavingDefault] = useState(false);
  const [defaultError, setDefaultError] = useState<string | null>(null);
  const [editing, setEditing] = useState<GroupRow | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function changeDefault(value: string) {
    const next = value === "" ? null : value;
    setSavingDefault(true);
    setDefaultError(null);
    try {
      const res = await fetch("/api/admin/groups/default", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: next }),
      });
      const data = (await res.json().catch(() => null)) as
        | { ok: boolean; error?: { code?: string; message?: string } }
        | null;
      if (!data?.ok) {
        setDefaultError(
          apiErrorMessage(t, data?.error?.code, data?.error?.message ?? t("common.failed")),
        );
        return;
      }
      setDefaultId(next);
    } catch {
      setDefaultError(t("common.networkError"));
    } finally {
      setSavingDefault(false);
    }
  }

  async function remove(group: GroupRow) {
    if (!confirm(t("admin.groups.deleteConfirm", { name: group.name }))) return;
    setDeletingId(group.id);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/admin/groups/${group.id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => null)) as
        | { ok: boolean; error?: { code?: string; message?: string } }
        | null;
      if (!data?.ok) {
        setDeleteError(
          apiErrorMessage(t, data?.error?.code, data?.error?.message ?? t("common.failed")),
        );
        return;
      }
      window.location.reload();
    } catch {
      setDeleteError(t("common.networkError"));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-foreground">
              {t("admin.groups.default.title")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("admin.groups.default.hint")}
            </p>
          </div>
          <select
            value={defaultId ?? ""}
            disabled={savingDefault}
            onChange={(e) => changeDefault(e.target.value)}
            aria-label={t("admin.groups.default.title")}
            className="h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 sm:w-64"
          >
            <option value="">{t("admin.groups.default.none")}</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </div>
        {defaultError && (
          <p className="mt-2 text-sm text-destructive">{defaultError}</p>
        )}
      </Card>

      {deleteError && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {deleteError}
        </div>
      )}

      <Card data-groups-table padded={false} className="overflow-hidden">
        {groups.length === 0 ? (
          <div className="p-4 sm:p-6">
            <EmptyState
              icon={<Layers className="h-5 w-5" />}
              title={t("admin.groups.empty.title")}
              description={t("admin.groups.empty.description")}
            />
          </div>
        ) : (
          <Table bare>
            <THead>
              <TR>
                <TH>{t("admin.groups.column.name")}</TH>
                <TH>{t("admin.groups.column.members")}</TH>
                <TH>{t("admin.groups.column.quota")}</TH>
                <TH>{t("admin.groups.column.models")}</TH>
                <TH className="hidden xl:table-cell">
                  {t("admin.users.allocation.maxActiveKeys")}
                </TH>
                <TH className="w-28 text-right">{t("common.actions")}</TH>
              </TR>
            </THead>
            <TBody>
              {groups.map((group) => (
                <TR key={group.id}>
                  <TD>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{group.name}</span>
                      {group.id === defaultId && (
                        <Badge tone="primary">{t("admin.groups.default.badge")}</Badge>
                      )}
                    </div>
                    {group.description && (
                      <div className="text-xs text-muted-foreground">{group.description}</div>
                    )}
                  </TD>
                  <TD className="whitespace-nowrap text-muted-foreground">
                    {t("admin.groups.members", { count: group.memberCount })}
                  </TD>
                  <TD className="whitespace-nowrap">{quotaLabel(t, group)}</TD>
                  <TD className="whitespace-nowrap">
                    <AllowedModelsSummary
                      allowedModels={group.allowedModels}
                      groups={modelGroups}
                    />
                  </TD>
                  <TD className="hidden whitespace-nowrap text-muted-foreground xl:table-cell">
                    {group.maxActiveKeys > 0
                      ? group.maxActiveKeys
                      : t("admin.users.allocation.uncapped")}
                  </TD>
                  <TD className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t("admin.groups.edit")}
                        title={t("admin.groups.edit")}
                        onClick={() => setEditing(group)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t("admin.groups.delete")}
                        title={t("admin.groups.delete")}
                        loading={deletingId === group.id}
                        disabled={deletingId !== null}
                        onClick={() => remove(group)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      {editing && (
        <Modal open onClose={() => setEditing(null)} wide title={t("admin.groups.edit")}>
          <GroupForm
            group={editing}
            memberCount={editing.memberCount}
            modelGroups={modelGroups}
            searchServices={searchServices}
            plans={plans}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              window.location.reload();
            }}
          />
        </Modal>
      )}
    </div>
  );
}
