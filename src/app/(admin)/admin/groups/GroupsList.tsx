"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from "@/components/ui/Modal";
import { Table, THead, TBody, TR, TH, TD, EmptyState } from "@/components/ui/Table";
import { AllowedModelsSummary } from "@/components/models/AllowedModelsSummary";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import type { ModelGroup } from "@/lib/admin/model-groups";
import type { UserGroup } from "@/lib/db/types";
import { Layers, Pencil, Star, Trash2 } from "lucide-react";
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

export function GroupsList({
  groups,
  defaultGroupId,
  modelGroups,
  searchServices,
  plans,
}: GroupsListProps) {
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<GroupRow | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  /**
   * One button, both directions: the star shows whether this group is the
   * default, and pressing it flips that. A separate "none" choice would be a
   * third state the operator has to seek out to undo a mark they just made.
   */
  async function toggleDefault(group: GroupRow) {
    try {
      const res = await fetch("/api/admin/groups/default", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: group.id === defaultGroupId ? null : group.id }),
      });
      const data = (await res.json().catch(() => null)) as
        | { ok: boolean; error?: { code?: string; message?: string } }
        | null;
      if (!data?.ok) {
        alert(apiErrorMessage(t, data?.error?.code, data?.error?.message ?? t("common.failed")));
        return;
      }
      startTransition(() => window.location.reload());
    } catch {
      alert(t("common.networkError"));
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
                <TH>{t("admin.groups.column.models")}</TH>
                <TH className="hidden xl:table-cell">
                  {t("admin.groups.column.searchServices")}
                </TH>
                <TH className="hidden xl:table-cell">{t("admin.groups.column.plans")}</TH>
                <TH className="w-32">{t("common.actions")}</TH>
              </TR>
            </THead>
            <TBody>
              {groups.map((group) => (
                <TR
                  key={group.id}
                  className={group.id === defaultGroupId ? "bg-primary/[0.04]" : undefined}
                >
                  <TD>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{group.name}</span>
                      {group.id === defaultGroupId && (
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
                  <TD className="whitespace-nowrap">
                    <AllowedModelsSummary
                      allowedModels={group.allowedModels}
                      groups={modelGroups}
                    />
                  </TD>
                  <TD className="hidden whitespace-nowrap text-muted-foreground xl:table-cell">
                    {group.allowedSearchProviders === null
                      ? t("admin.users.allocation.allSearchServicesToggle")
                      : group.allowedSearchProviders.length === 0
                        ? t("models.summary.none")
                        : t("admin.groups.countSelected", {
                            count: group.allowedSearchProviders.length,
                          })}
                  </TD>
                  <TD className="hidden whitespace-nowrap text-muted-foreground xl:table-cell">
                    {group.allowedPlans.length === 0
                      ? t("admin.users.allocation.noPlansConfigured")
                      : t("admin.groups.countSelected", { count: group.allowedPlans.length })}
                  </TD>
                  <TD>
                    <div className="flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={
                          group.id === defaultGroupId
                            ? t("admin.groups.unsetDefault")
                            : t("admin.groups.setDefault")
                        }
                        title={
                          group.id === defaultGroupId
                            ? t("admin.groups.unsetDefault")
                            : t("admin.groups.setDefault")
                        }
                        onClick={() => toggleDefault(group)}
                        disabled={pending}
                        className={
                          group.id === defaultGroupId
                            ? "text-primary"
                            : "text-muted-foreground"
                        }
                      >
                        <Star
                          className="h-4 w-4"
                          fill={group.id === defaultGroupId ? "currentColor" : "none"}
                        />
                      </Button>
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
        <Modal open={true} onOpenChange={(o) => { if (!o) (() => setEditing(null))(); }}>
          <ModalContent wide>
            <ModalHeader>
              <ModalTitle>{t("admin.groups.edit")}</ModalTitle>
            </ModalHeader>
            <ModalBody>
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
            </ModalBody>
          </ModalContent>
        </Modal>
      )}
    </div>
  );
}
