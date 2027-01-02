"use client";

/**
 * The provider's model mapping: one row per client id -> upstream model,
 * collapsible and searchable. In edit mode it carries sync / add / per-row
 * edit / confirmed remove; in readOnly (preview) mode it shows the same facts
 * with no controls — editing lives in the unified top action's edit flow.
 */
import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Minus, Plus, RefreshCw, Settings } from "lucide-react";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";

export function ProviderModelList({
  mapping,
  status,
  meta,
  onSync,
  onEdit,
  onRemove,
  readOnly = false,
}: {
  mapping: Record<string, string>;
  status?: ReactNode;
  /** Optional per-row extra facts (price, enabled, capability) keyed by client id. */
  meta?: Record<string, ReactNode>;
  /** Opens the existing edit flow, where sync merges additively and the user saves. */
  onSync?: () => void;
  /** Opens the edit flow to add / adjust a mapping. */
  onEdit?: () => void;
  /** Asks to remove one mapping (confirmed by the caller). */
  onRemove?: (clientId: string) => void;
  /** Preview mode: show the mapping, hide every editing control. */
  readOnly?: boolean;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const rows = useMemo(
    () =>
      Object.entries(mapping).filter(
        ([client, upstream]) =>
          !q || client.toLowerCase().includes(q) || upstream.toLowerCase().includes(q),
      ),
    [mapping, q],
  );
  return (
    <details open className="group rounded-md border border-border">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2 text-sm font-medium text-foreground">
        <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
        {t("admin.providers.table.models")}
        <span className="font-mono text-xs text-muted-foreground">{Object.keys(mapping).length}</span>
        {status}
        <span className="flex-1" />
        {!readOnly && (
          <>
            {onSync && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={(event) => {
                  event.preventDefault();
                  onSync();
                }}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                {t("admin.providers.syncModels")}
              </Button>
            )}
            {onEdit && (
              <Button
                type="button"
                size="icon"
                variant="outline"
                title={t("common.edit")}
                aria-label={t("common.edit")}
                onClick={(event) => {
                  event.preventDefault();
                  onEdit();
                }}
              >
                <Plus className="h-4 w-4" aria-hidden />
              </Button>
            )}
          </>
        )}
      </summary>
      <div className="space-y-2 border-t border-border px-3 py-2">
        <Input
          label={t("admin.providers.ws.search")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ul className="max-h-64 space-y-1 overflow-y-auto">
          {rows.map(([client, upstream]) => (
            <li key={client} className="flex min-w-0 flex-wrap items-center gap-2 rounded-md bg-muted/40 px-2 py-1.5 text-xs">
              <code className="min-w-0 truncate font-mono text-foreground">{client}</code>
              <span className="text-muted-foreground" aria-hidden>→</span>
              <code className="min-w-0 truncate font-mono text-muted-foreground">{upstream}</code>
              {meta?.[client]}
              <span className="flex-1" />
              {!readOnly && (
                <>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-10 w-10"
                    title={t("common.edit")}
                    aria-label={t("common.edit")}
                    onClick={() => onEdit?.()}
                  >
                    <Settings className="h-3.5 w-3.5" aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-10 w-10 text-muted-foreground hover:text-destructive"
                    title={t("common.delete")}
                    aria-label={t("common.delete")}
                    onClick={() => onRemove?.(client)}
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden />
                  </Button>
                </>
              )}
            </li>
          ))}
          {rows.length === 0 && (
            <li className="px-2 py-3 text-xs text-muted-foreground">{t("admin.providers.ws.noMatch")}</li>
          )}
        </ul>
      </div>
    </details>
  );
}