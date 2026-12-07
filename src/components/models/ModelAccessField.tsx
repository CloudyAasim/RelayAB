"use client";

import { useT } from "@/components/i18n/I18nProvider";
import { groupAllowedModels, type ModelGroup } from "@/lib/admin/model-groups";
import { groupLabel } from "./AllowedModelsSummary";

interface ModelAccessFieldProps {
  /** The catalogue, grouped by kind. */
  modelGroups: ModelGroup[];
  /** Models currently granted. Ignored for rendering when `allModels`. */
  selected: Set<string>;
  /** `true` = every model (stored as an empty array), list hidden. */
  allModels: boolean;
  /** Read-only while a group provides the policy. */
  disabled?: boolean;
  onToggleModel: (model: string) => void;
  onToggleGroup: (models: string[], select: boolean) => void;
}

/**
 * The model whitelist, as checkboxes grouped by kind.
 *
 * Shared by the per-account modal and the group editor so the two cannot drift
 * apart. It also renders grants the catalogue no longer knows — a model removed
 * from a provider leaves its id in `allowed_models`, and an editor that only
 * enumerates the catalogue would show no checkbox for it. The old form then
 * resubmitted the orphan on every save, so it could never be revoked. The
 * "other models" section below is that missing checkbox.
 */
export function ModelAccessField({
  modelGroups,
  selected,
  allModels,
  disabled = false,
  onToggleModel,
  onToggleGroup,
}: ModelAccessFieldProps) {
  const t = useT();

  if (allModels) return null;
  if (modelGroups.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        {t("admin.users.allocation.noModelsConfigured")}
      </p>
    );
  }

  const { others } = groupAllowedModels(Array.from(selected), modelGroups);

  return (
    <div className="max-h-64 space-y-3 overflow-y-auto pr-1">
      {modelGroups.map((group) => {
        const selectedCount = group.models.filter((m) => selected.has(m)).length;
        const allSelected = selectedCount === group.models.length;
        return (
          <section key={group.kind} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-medium text-muted-foreground">
                {groupLabel(t, group.kind)}
                <span className="ml-1.5 font-normal text-muted-foreground/70">
                  {selectedCount}/{group.models.length}
                </span>
              </h4>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={allSelected}
                  disabled={disabled}
                  onChange={() => onToggleGroup(group.models, !allSelected)}
                  className="h-3.5 w-3.5 rounded border-input text-primary focus:ring-ring disabled:opacity-50"
                />
                {t("admin.users.allocation.groupSelectAll")}
              </label>
            </div>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {group.models.map((m) => (
                <label
                  key={m}
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(m)}
                    disabled={disabled}
                    onChange={() => onToggleModel(m)}
                    className="h-4 w-4 rounded border-input text-primary focus:ring-ring disabled:opacity-50"
                  />
                  <code className="truncate font-mono text-xs">{m}</code>
                </label>
              ))}
            </div>
          </section>
        );
      })}

      {others.length > 0 && (
        <section className="space-y-1.5">
          <h4 className="text-xs font-medium text-muted-foreground">
            {t("models.summary.other")}
            <span className="ml-1.5 font-normal text-muted-foreground/70">
              {others.length}
            </span>
          </h4>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {others.map((m) => (
              <label
                key={m}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent"
              >
                <input
                  type="checkbox"
                  checked={selected.has(m)}
                  disabled={disabled}
                  onChange={() => onToggleModel(m)}
                  className="h-4 w-4 rounded border-input text-primary focus:ring-ring disabled:opacity-50"
                />
                <code className="truncate font-mono text-xs">{m}</code>
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {t("admin.users.allocation.orphanModelsHint")}
          </p>
        </section>
      )}
    </div>
  );
}
