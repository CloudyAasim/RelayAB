"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/Input";
import { NumericInput } from "@/components/ui/NumericInput";
import { InfoHint } from "@/components/ui/InfoHint";
import { Select } from "@/components/ui/Select";
import { FormFooter, FormStatus } from "@/components/ui/FormStatus";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";
import { parseNumberShorthand } from "@/lib/format/number";
import {
  LOCAL_PLAN_TYPES,
  type LocalPlanType,
  type PlanProviderOption,
  type PublicPlan,
} from "@/lib/plans/types";
import { PoolParametersEditor } from "./PoolParametersEditor";
import { Plus, Save, Trash2 } from "lucide-react";

/** One row of an other-provider pool, as the form edits it. */
interface PoolRow {
  /** React list key, stable across add/remove; never sent. */
  key: string;
  /** The stored id, when the row came from the server. */
  id?: string;
  providerId: string;
  model: string;
  /** Kept as text so an empty box stays empty rather than becoming 0. */
  weight: string;
  /** Request parameters forced for this model (per-entry, not plan-wide). */
  parameters: Record<string, unknown>;
}

interface Props {
  /** Present → edit mode (PATCH); absent → create mode (POST). */
  plan?: PublicPlan;
  /** The providers and their client models the pool editor can pick from. */
  providers: PlanProviderOption[];
  onSaved?: () => void;
}

/**
 * The pool an other provider starts with.
 *
 * An empty pool on an existing row still gets one blank row: a table with no
 * rows gives the operator nothing to fill in and no remove button to reason
 * about.
 */
function seedPool(plan?: PublicPlan): PoolRow[] {
  const stored = plan?.pool ?? [];
  if (stored.length > 0) {
    return stored.map((entry, index) => ({
      key: entry.id || `pool-${index}`,
      id: entry.id,
      providerId: entry.providerId,
      model: entry.model,
      weight: String(entry.weight),
      parameters: entry.parameters ?? {},
    }));
  }
  return [{ key: "default", providerId: "", model: "", weight: "1", parameters: {} }];
}

/**
 * Editor for one 其它服务商 record.
 *
 * The record is stored as a local plan in the plans table, but it is not a
 * subscription plan: it names a model of its own and spreads calls over a pool
 * of `(provider, model)` pairs. It therefore lives only on the 其它 tab and is
 * never shown or edited from the plans pages.
 */
export function OtherProviderForm({ plan, providers, onSaved }: Props) {
  const t = useT();
  const router = useRouter();
  const editing = Boolean(plan);

  const [name, setName] = useState(plan?.name ?? "");
  const [localModel, setLocalModel] = useState(plan?.localModel ?? "");
  const [localType, setLocalType] = useState<LocalPlanType>(plan?.localType ?? "translation");
  const [poolRows, setPoolRows] = useState<PoolRow[]>(() => seedPool(plan));
  const [parameterErrors, setParameterErrors] = useState<Record<string, string | null>>({});
  const [priority, setPriority] = useState(String(plan?.priority ?? 1));
  const [enabled, setEnabled] = useState(plan?.enabled ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]> | null>(null);
  const [saved, setSaved] = useState(false);

  const nextPoolKey = useRef(0);

  function updatePoolRow(key: string, patch: Partial<PoolRow>) {
    setPoolRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function changePoolProvider(key: string, providerId: string) {
    const models = providers.find((p) => p.id === providerId)?.models ?? [];
    setPoolRows((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        // Keeping a model the new provider does not serve would submit a pair
        // the server refuses; snap to its first model instead.
        const model = models.includes(row.model) ? row.model : models[0] ?? "";
        return { ...row, providerId, model };
      }),
    );
  }

  function addPoolRow() {
    const key = `new-pool-${nextPoolKey.current++}`;
    setPoolRows((prev) => [
      ...prev,
      { key, providerId: "", model: "", weight: "1", parameters: {} },
    ]);
  }

  function removePoolRow(key: string) {
    setPoolRows((prev) => (prev.length === 1 ? prev : prev.filter((row) => row.key !== key)));
    setParameterErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function fieldError(field: string): string | undefined {
    return fieldErrors?.[field]?.[0];
  }

  async function save() {
    setFieldErrors(null);
    setSaved(false);

    const wantedModel = localModel.trim();
    if (!wantedModel) {
      setError(t("admin.plans.localModel.required"));
      return;
    }
    // A row the operator added and never filled in is not an entry; one with
    // only half a pair is a mistake worth naming.
    const keptPool = poolRows.filter((row) => row.providerId || row.model);
    if (keptPool.length === 0) {
      setError(t("admin.plans.pool.required"));
      return;
    }
    const incomplete = keptPool.findIndex((row) => !row.providerId || !row.model);
    if (incomplete !== -1) {
      setError(t("admin.plans.pool.incomplete", { index: incomplete + 1 }));
      return;
    }
    // Two rows with the same pair would let one shadow the other in the
    // rotation; the server refuses it, so name it here before sending.
    const seen = new Set<string>();
    const duplicate = keptPool.findIndex((row) => {
      const pair = `${row.providerId}\u0000${row.model}`;
      if (seen.has(pair)) return true;
      seen.add(pair);
      return false;
    });
    if (duplicate !== -1) {
      setError(t("admin.plans.pool.duplicate", { index: duplicate + 1 }));
      return;
    }
    const weights = keptPool.map((row) => {
      // An empty box is the default share (1), not a parked entry.
      return parseNumberShorthand(row.weight) ?? 1;
    });
    if (!weights.some((w) => w > 0)) {
      setError(t("admin.plans.pool.weight.required"));
      return;
    }
    const parameterError = Object.values(parameterErrors).find((message) => Boolean(message));
    if (parameterError) {
      setError(parameterError);
      return;
    }

    const payload: Record<string, unknown> = {
      name,
      kind: "local",
      priority: parseNumberShorthand(priority) ?? 1,
      enabled,
    };
    payload.localModel = wantedModel;
    payload.localType = localType;
    payload.pool = keptPool.map((row, index) => ({
      ...(row.id ? { id: row.id } : {}),
      providerId: row.providerId,
      model: row.model,
      weight: weights[index],
      ...(Object.keys(row.parameters).length > 0 ? { parameters: row.parameters } : {}),
    }));

    setBusy(true);
    setError(null);
    try {
      if (editing) await adminApi.otherProviders.update(plan!.id, payload);
      else await adminApi.otherProviders.create(payload);
      setSaved(true);
      onSaved?.();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        const base = apiErrorMessage(t, err.code, err.message);
        // `bad_request` maps to a fixed sentence; include the server's
        // validation detail so a rejected pool row says which one and why.
        const detail =
          err.code === "bad_request" && err.message ? String(err.message) : "";
        setError(detail ? `${base} ${detail}` : base);
        setFieldErrors(err.fieldErrors ?? null);
      } else {
        setError(t("common.networkError"));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Input
        label={t("admin.plans.otherName")}
        error={fieldError("name")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        required
      />

      <Select
        id="plan-local-type"
        label={t("admin.plans.localType")}
        labelHint={t("admin.plans.localType.hint")}
        value={localType}
        onChange={(e) => setLocalType(e.target.value as LocalPlanType)}
      >
        {LOCAL_PLAN_TYPES.map((value) => (
          <option key={value} value={value}>
            {t(`admin.plans.localType.${value}`)}
          </option>
        ))}
      </Select>

      <Input
        label={t("admin.plans.localModel")}
        labelHint={t("admin.plans.localModel.hint")}
        error={fieldError("localModel")}
        value={localModel}
        onChange={(e) => setLocalModel(e.target.value)}
        placeholder="web-translate"
        spellCheck={false}
        className="font-mono"
      />

      <div>
        <p className="flex items-center gap-1 text-sm font-medium text-foreground">
          {t("admin.plans.pool")}
          <InfoHint text={t("admin.plans.pool.hint")} label={t("admin.plans.pool")} />
        </p>
      </div>

      {providers.length === 0 ? (
        <p className="rounded-md border border-border p-3 text-sm text-muted-foreground">
          {t("admin.plans.pool.noProviders")}
        </p>
      ) : (
        <div className="space-y-3">
          {poolRows.map((row, index) => {
            const provider = providers.find((p) => p.id === row.providerId);
            const models = provider?.models ?? [];
            const providerMissing = Boolean(row.providerId) && !provider;
            const modelMissing = Boolean(row.model) && !models.includes(row.model);
            return (
              <div
                key={row.key}
                className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem_auto] items-end gap-3 rounded-md border border-border p-3"
              >
                <Select
                  id={`pool-provider-${row.key}`}
                  label={t("admin.plans.pool.provider")}
                  value={row.providerId}
                  onChange={(e) => changePoolProvider(row.key, e.target.value)}
                >
                  <option value="">{t("admin.plans.pool.provider.placeholder")}</option>
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.enabled
                        ? p.name
                        : t("admin.plans.pool.providerDisabled", { name: p.name })}
                    </option>
                  ))}
                  {providerMissing && (
                    <option value={row.providerId}>
                      {t("admin.plans.pool.providerMissing", { id: row.providerId })}
                    </option>
                  )}
                </Select>
                <Select
                  id={`pool-model-${row.key}`}
                  label={t("admin.plans.pool.model")}
                  value={row.model}
                  disabled={!row.providerId}
                  onChange={(e) => updatePoolRow(row.key, { model: e.target.value })}
                >
                  <option value="">{t("admin.plans.pool.model.placeholder")}</option>
                  {models.map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                  {modelMissing && (
                    <option value={row.model}>
                      {t("admin.plans.pool.modelMissing", { model: row.model })}
                    </option>
                  )}
                </Select>
                <NumericInput
                  id={`pool-weight-${row.key}`}
                  allowBlank
                  label={t("admin.plans.pool.weight")}
                  value={parseNumberShorthand(row.weight)}
                  onChange={(value) =>
                    updatePoolRow(row.key, { weight: value === null ? "" : String(value) })
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  disabled={poolRows.length === 1}
                  aria-label={t("admin.plans.pool.remove")}
                  title={t("admin.plans.pool.remove")}
                  onClick={() => removePoolRow(row.key)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
                <div className="col-span-4">
                  <PoolParametersEditor
                    rowKey={row.key}
                    parameters={row.parameters}
                    onChange={(parameters) => updatePoolRow(row.key, { parameters })}
                    onError={(message) =>
                      setParameterErrors((prev) => ({ ...prev, [row.key]: message }))
                    }
                  />
                </div>
                <p className="col-span-4 text-xs text-muted-foreground">
                  {index + 1} / {poolRows.length}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {providers.length > 0 && (
        <Button type="button" variant="outline" size="sm" onClick={addPoolRow}>
          <Plus className="mr-1.5 h-4 w-4" />
          {t("admin.plans.pool.add")}
        </Button>
      )}

      <div className="grid grid-cols-2 gap-4">
        <NumericInput
          allowBlank
          label={t("admin.plans.priority")}
          labelHint={t("admin.plans.priority.hint")}
          error={fieldError("priority")}
          value={parseNumberShorthand(priority)}
          onChange={(value) => setPriority(value === null ? "" : String(value))}
        />
        <label htmlFor="plan-enabled" className="flex items-center gap-2 pt-6 text-sm">
          <Switch id="plan-enabled" checked={enabled} onCheckedChange={setEnabled} />
          {t("dashboard.status.enabled")}
        </label>
      </div>

      <FormStatus error={error} saved={saved} savedText={t("admin.plans.saved")} />

      <FormFooter>
        <Button type="button" loading={busy} onClick={save}>
          <Save className="mr-1.5 h-4 w-4" />
          {t("common.save")}
        </Button>
      </FormFooter>
    </div>
  );
}
