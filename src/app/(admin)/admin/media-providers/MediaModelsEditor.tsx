"use client";

/**
 * Structured editor for a media provider's models.
 *
 * The models used to be one JSON textarea. That made a simple list of four
 * fields (client name, upstream name, price, enabled) look like a protocol
 * document, and a single typo failed the whole save. They are ordinary rows
 * now; the advanced protocol editor is reserved for the specs themselves.
 */
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { NumericInput } from "@/components/ui/NumericInput";
import { Switch } from "@/components/ui/Switch";
import { Badge } from "@/components/ui/Badge";
import { useT } from "@/components/i18n/I18nProvider";
import { Plus, Trash2 } from "lucide-react";

export interface MediaModelRow {
  key: string;
  clientId: string;
  upstreamId: string;
  pricePerItem: number;
  enabled: boolean;
}

export function rowsFromModels(models: Record<string, unknown> | undefined): MediaModelRow[] {
  return Object.entries(models ?? {}).map(([clientId, raw], index) => {
    const cfg = (raw ?? {}) as Record<string, unknown>;
    return {
      key: `row-${index}-${clientId}`,
      clientId,
      upstreamId: typeof cfg.upstreamId === "string" && cfg.upstreamId ? cfg.upstreamId : clientId,
      pricePerItem: typeof cfg.pricePerItem === "number" ? cfg.pricePerItem : 0,
      enabled: cfg.enabled !== false,
    };
  });
}

export function modelsFromRows(rows: readonly MediaModelRow[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const row of rows) {
    const clientId = row.clientId.trim();
    if (!clientId) continue;
    out[clientId] = {
      upstreamId: row.upstreamId.trim() || clientId,
      pricePerItem: Number.isFinite(row.pricePerItem) ? Math.max(0, row.pricePerItem) : 0,
      enabled: row.enabled,
    };
  }
  return out;
}

export function modelRowsProblem(rows: readonly MediaModelRow[]): string | null {
  const seen = new Set<string>();
  for (const row of rows) {
    const id = row.clientId.trim();
    if (!id) return "empty";
    if (seen.has(id)) return `duplicate:${id}`;
    seen.add(id);
    if (row.pricePerItem < 0) return "negative";
  }
  return null;
}

export function MediaModelsEditor({
  rows,
  onChange,
  capabilityOf,
}: {
  rows: MediaModelRow[];
  onChange: (next: MediaModelRow[]) => void;
  /** The capability the current protocol serves this model under, if known. */
  capabilityOf: (clientId: string) => string | null;
}) {
  const t = useT();

  const update = (index: number, patch: Partial<MediaModelRow>): void => {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-foreground">{t("admin.mediaProviders.models")}</p>
          <p className="text-xs text-muted-foreground">{t("admin.mediaProviders.modelsHint")}</p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            onChange([
              ...rows,
              {
                key: `new-${rows.length}-${Date.now()}`,
                clientId: "",
                upstreamId: "",
                pricePerItem: 0,
                enabled: true,
              },
            ])
          }
        >
          <Plus className="mr-1 h-3.5 w-3.5" />
          {t("admin.mediaProviders.modelsAdd")}
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
          {t("admin.mediaProviders.modelsEmpty")}
        </p>
      ) : (
        <div className="space-y-2">
          <div className="hidden grid-cols-[1.2fr_1.2fr_0.8fr_0.7fr_auto_2rem] gap-2 px-1 text-xs text-muted-foreground md:grid">
            <span>{t("admin.mediaProviders.models.clientId")}</span>
            <span>{t("admin.mediaProviders.models.upstreamId")}</span>
            <span>{t("admin.mediaProviders.models.capability")}</span>
            <span>{t("admin.mediaProviders.models.price")}</span>
            <span>{t("dashboard.status.enabled")}</span>
            <span />
          </div>
          {rows.map((row, index) => {
            const capability = row.clientId.trim() ? capabilityOf(row.clientId.trim()) : null;
            return (
              <div
                key={row.key}
                className="grid grid-cols-1 gap-2 rounded-md border border-border p-2 md:grid-cols-[1.2fr_1.2fr_0.8fr_0.7fr_auto_2rem] md:items-center md:border-0 md:p-1"
              >
                <Input
                  aria-label={t("admin.mediaProviders.models.clientId")}
                  value={row.clientId}
                  onChange={(e) => update(index, { clientId: e.target.value })}
                  placeholder="image-01"
                />
                <Input
                  aria-label={t("admin.mediaProviders.models.upstreamId")}
                  value={row.upstreamId}
                  onChange={(e) => update(index, { upstreamId: e.target.value })}
                  placeholder={row.clientId || "upstream-model"}
                />
                <div className="flex items-center">
                  {capability ? (
                    <Badge tone="primary">{capability}</Badge>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </div>
                <NumericInput
                  aria-label={t("admin.mediaProviders.models.price")}
                  value={row.pricePerItem}
                  onChange={(value) => update(index, { pricePerItem: value ?? 0 })}
                />
                <div className="flex items-center">
                  <Switch
                    checked={row.enabled}
                    onCheckedChange={(checked) => update(index, { enabled: checked })}
                    aria-label={t("dashboard.status.enabled")}
                  />
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={t("admin.mediaProviders.modelsRemove")}
                  title={t("admin.mediaProviders.modelsRemove")}
                  onClick={() => onChange(rows.filter((_, i) => i !== index))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
