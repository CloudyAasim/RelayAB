"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FormStatus } from "@/components/ui/FormStatus";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Table, THead, TBody, TR, TH, TD, EmptyState } from "@/components/ui/Table";
import { ConfirmDialog, DrawerForm } from "@/components/shared";
import { AllowedModelsSummary } from "@/components/models/AllowedModelsSummary";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";
import type { ModelGroup } from "@/lib/admin/model-groups";
import type { UserGroup } from "@/lib/db/types";
import { Layers, Pencil, Star, Trash2 } from "lucide-react";
import { GroupForm } from "./GroupForm";
import { MobileRowDetail, DetailItem } from "@/components/shared/MobileRowDetail";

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
  const router = useRouter();
  const [rowError, setRowError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<GroupRow | null>(null);
  const [deleting, setDeleting] = useState<GroupRow | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  /**
   * One button, both directions: the star shows whether this group is the
   * default, and pressing it flips that. A separate "none" choice would be a
   * third state the operator has to seek out to undo a mark they just made.
   */
  async function toggleDefault(group: GroupRow) {
    try {
      await adminApi.groups.setDefault(group.id === defaultGroupId ? null : group.id);
      startTransition(() => router.refresh());
    } catch (err) {
      setRowError(err instanceof ApiClientError
        ? apiErrorMessage(t, err.code, err.message)
        : t("common.networkError"));
    }
  }

  async function remove() {
    if (!deleting) return;
    const group = deleting;
    setDeletingId(group.id);
    setDeleteError(null);
    try {
      await adminApi.groups.remove(group.id);
      setDeleting(null);
      router.refresh();
    } catch (err) {
      setDeleteError(err instanceof ApiClientError
        ? apiErrorMessage(t, err.code, err.message)
        : t("common.networkError"));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <FormStatus error={rowError} />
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
          <Table bare className="admin-stack">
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
                  className={undefined}
                >
                  <TD data-role="name">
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
                  <TD data-secondary className="hidden whitespace-nowrap text-muted-foreground md:table-cell">
                    {t("admin.groups.members", { count: group.memberCount })}
                  </TD>
                  <TD data-secondary className="hidden whitespace-nowrap md:table-cell">
                    <AllowedModelsSummary
                      allowedModels={group.allowedModels}
                      groups={modelGroups}
                    />
                  </TD>
                  <TD data-secondary className="hidden whitespace-nowrap text-muted-foreground xl:table-cell">
                    {group.allowedSearchProviders === null
                      ? t("admin.users.allocation.allSearchServicesToggle")
                      : group.allowedSearchProviders.length === 0
                        ? t("models.summary.none")
                        : t("admin.groups.countSelected", {
                            count: group.allowedSearchProviders.length,
                          })}
                  </TD>
                  <TD data-secondary className="hidden whitespace-nowrap text-muted-foreground xl:table-cell">
                    {group.allowedPlans.length === 0
                      ? t("admin.users.allocation.noPlansConfigured")
                      : t("admin.groups.countSelected", { count: group.allowedPlans.length })}
                  </TD>
                  <TD className="" data-role="actions">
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
                        onClick={() => {
                          setDeleteError(null);
                          setDeleting(group);
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </TD>
                <MobileRowDetail>
                  <DetailItem label={t("admin.groups.column.members")}>{t("admin.groups.members", { count: group.memberCount })}</DetailItem>
                  <DetailItem label={t("admin.groups.column.models")}>{<AllowedModelsSummary allowedModels={group.allowedModels} groups={modelGroups} />}</DetailItem>
                  <DetailItem label={t("admin.groups.column.searchServices")}>{group.allowedSearchProviders === null ? t("admin.users.allocation.allSearchServicesToggle") : group.allowedSearchProviders.length === 0 ? t("models.summary.none") : t("admin.groups.countSelected", { count: group.allowedSearchProviders.length })}</DetailItem>
                  <DetailItem label={t("admin.groups.column.plans")}>{group.allowedPlans.length === 0 ? t("admin.users.allocation.noPlansConfigured") : t("admin.groups.countSelected", { count: group.allowedPlans.length })}</DetailItem>
                </MobileRowDetail>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <DrawerForm
        open={editing !== null}
        onOpenChange={(open) => { if (!open) setEditing(null); }}
        title={t("admin.groups.edit")}
        wide
      >
        {editing && (
          <GroupForm
            group={editing}
            memberCount={editing.memberCount}
            modelGroups={modelGroups}
            searchServices={searchServices}
            plans={plans}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              router.refresh();
            }}
          />
        )}
      </DrawerForm>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => { if (!open && deletingId === null) setDeleting(null); }}
        title={t("admin.groups.delete")}
        description={deleting ? (
          <span className="block space-y-2">
            <span className="block">{t("admin.groups.deleteConfirm", { name: deleting.name })}</span>
            {deleteError && (
              <span role="alert" className="block text-destructive">{deleteError}</span>
            )}
          </span>
        ) : undefined}
        confirmLabel={t("admin.groups.delete")}
        cancelLabel={t("common.cancel")}
        destructive
        busy={deletingId !== null}
        onConfirm={remove}
      />
    </div>
  );
}
