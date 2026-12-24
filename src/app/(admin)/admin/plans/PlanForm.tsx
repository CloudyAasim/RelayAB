"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Input, Textarea } from "@/components/ui/Input";
import { NumericInput } from "@/components/ui/NumericInput";
import { InfoHint } from "@/components/ui/InfoHint";
import { Select } from "@/components/ui/Select";
import { FormFooter, FormStatus } from "@/components/ui/FormStatus";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { parseNumberShorthand } from "@/lib/format/number";
import {
  LOCAL_PLAN_TYPES,
  PLAN_KINDS,
  normalizeHost,
  type LocalPlanType,
  type PlanKind,
  type PlanProviderOption,
  type PublicPlan,
} from "@/lib/plans/types";
import {
  LOCAL_PLAN_PROTECTED_PARAMETERS,
  LOCAL_PLAN_REASONING_LEVELS,
  LOCAL_PLAN_THINKING_TYPES,
  buildLocalPlanParameters,
  readLocalPlanParameterDraft,
} from "@/lib/plans/parameters";
import { Activity, Plus, Save, Trash2 } from "lucide-react";
import { ProbeFailureText, ProbeResult } from "./ProbeResult";
import { runProbe, type ProbeFailure, type ProbeResultData } from "./probe-client";

const DEFAULT_PROBE_PATH = "/v1/token_plan/remains";

/** One row of the address table, as the form edits it. */
interface UpstreamRow {
  /** React list key, stable across add/remove; never sent. */
  key: string;
  /** The stored id, when the row came from the server. */
  id?: string;
  host: string;
  baseUrl: string;
  probePath: string;
}

/** One row of a local plan's pool, as the form edits it. */
interface PoolRow {
  /** React list key, stable across add/remove; never sent. */
  key: string;
  /** The stored id, when the row came from the server. */
  id?: string;
  providerId: string;
  model: string;
  /** Kept as text so an empty box stays empty rather than becoming 0. */
  weight: string;
}

interface RowProbe {
  busy: boolean;
  result: ProbeResultData | null;
  /** A failure of the probe *request*, already mapped to a dictionary key. */
  failure: ProbeFailure | null;
}

interface Props {
  /** Present → edit mode (PATCH); absent → create mode (POST). */
  plan?: PublicPlan;
  /** The providers and their client models the pool editor can pick from. */
  providers: PlanProviderOption[];
  /**
   * The 其它 provider tab creates and edits only 高并发翻译服务 (stored as a
   * local plan). The plan tab no longer offers that kind, so the two pages
   * cannot create each other's records.
   */
  localOnly?: boolean;
  onSaved?: () => void;
}

/**
 * The rows a plan starts with.
 *
 * A plan written before plans had several addresses carries only `baseUrl` /
 * `probePath`; it is presented as the as-yet-unbound catch-all rather than
 * forced into a row with a host, because that is exactly what it is.
 */
function seedRows(plan?: PublicPlan): UpstreamRow[] {
  const stored = plan?.upstreams ?? [];
  if (stored.length > 0) {
    return stored.map((u, index) => ({
      key: u.id || `upstream-${index}`,
      id: u.id,
      host: u.host ?? "",
      baseUrl: u.baseUrl,
      probePath: u.probePath ?? "",
    }));
  }
  return [
    {
      key: "default",
      ...(plan ? { id: "default" } : {}),
      host: "",
      baseUrl: plan?.baseUrl ?? "",
      probePath: plan?.probePath || DEFAULT_PROBE_PATH,
    },
  ];
}

/**
 * The pool a local plan starts with.
 *
 * An empty pool on an existing row (a hand-edited database, or a plan that was
 * just switched to local) still gets one blank row: a table with no rows gives
 * the operator nothing to fill in and no remove button to reason about.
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
    }));
  }
  return [{ key: "default", providerId: "", model: "", weight: "1" }];
}

const EMPTY_PROBE: RowProbe = { busy: false, result: null, failure: null };

/**
 * Editor for one plan.
 *
 * A passthrough plan is a table of gateway hosts → vendor addresses, plus the
 * vendor key and the priority. The table exists because a vendor splits its own
 * protocol across hosts — Code traffic goes to `agent.minimax.cn/mavis/…`, plain
 * API traffic to `api.minimax.com` — and the same credential is accepted by one
 * and refused by the other. The probe button sends the *unsaved* values of its
 * own row, so a wrong address or key is caught before the row exists.
 *
 * A local plan is the other shape: it names a model of its own (`localModel`)
 * and spreads calls over a pool of `(provider, model)` pairs. The editor hides
 * the address table and the vendor key for it, since a local plan has neither,
 * and shows the pool instead. Every pair is a provider plus one of that
 * provider's client models, so two providers serving the same model name are
 * two distinct rows.
 */
export function PlanForm({ plan, providers, localOnly = false, onSaved }: Props) {
  const t = useT();
  const router = useRouter();
  const editing = Boolean(plan);

  const [name, setName] = useState(plan?.name ?? "");
  const [kind, setKind] = useState<PlanKind>(localOnly ? "local" : plan?.kind ?? "minimax");
  const [rows, setRows] = useState<UpstreamRow[]>(() => seedRows(plan));
  const [localModel, setLocalModel] = useState(plan?.localModel ?? "");
  const [localType, setLocalType] = useState<LocalPlanType>(plan?.localType ?? "translation");
  const [poolRows, setPoolRows] = useState<PoolRow[]>(() => seedPool(plan));
  const [initialParameters] = useState(() => readLocalPlanParameterDraft(plan?.parameters));
  const [reasoningEffort, setReasoningEffort] = useState(initialParameters.reasoningEffort);
  const [reasoningCustom, setReasoningCustom] = useState(() => {
    const value = initialParameters.reasoningEffort.trim();
    return value !== "" && !(LOCAL_PLAN_REASONING_LEVELS as readonly string[]).includes(value);
  });
  const [thinkingType, setThinkingType] = useState(initialParameters.thinkingType);
  const [temperature, setTemperature] = useState(initialParameters.temperature);
  const [topP, setTopP] = useState(initialParameters.topP);
  const [maxTokens, setMaxTokens] = useState(initialParameters.maxTokens);
  const [extraJson, setExtraJson] = useState(initialParameters.extraJson);
  const [apiKey, setApiKey] = useState("");
  const [priority, setPriority] = useState(String(plan?.priority ?? 1));
  const [enabled, setEnabled] = useState(plan?.enabled ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [probes, setProbes] = useState<Record<string, RowProbe>>({});

  // New rows get a key the seeded ones cannot collide with: a stored row's key
  // is its id, and ids come from the server.
  const nextRowKey = useRef(0);
  const nextPoolKey = useRef(0);

  const local = localOnly || kind === "local";

  function updateRow(key: string, patch: Partial<UpstreamRow>) {
    setRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function addRow() {
    const key = `new-${nextRowKey.current++}`;
    setRows((prev) => [...prev, { key, host: "", baseUrl: "", probePath: DEFAULT_PROBE_PATH }]);
  }

  function removeRow(key: string) {
    setRows((prev) => (prev.length === 1 ? prev : prev.filter((row) => row.key !== key)));
    setProbes((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function setProbe(key: string, patch: Partial<RowProbe>) {
    setProbes((prev) => ({ ...prev, [key]: { ...(prev[key] ?? EMPTY_PROBE), ...patch } }));
  }

  async function probeRow(row: UpstreamRow) {
    setProbe(row.key, { busy: true, result: null, failure: null });
    const outcome = await runProbe({
      // The stored key is reused when the box is blank — it never comes back to
      // the browser, so there is nothing to prefill it with.
      ...(plan && !apiKey ? { id: plan.id } : {}),
      baseUrl: row.baseUrl,
      apiKey,
      // The probe endpoint rejects an empty path, and a blank box means the
      // vendor's default rather than "no path".
      probePath: row.probePath.trim() || DEFAULT_PROBE_PATH,
    });
    if (outcome.kind === "failure") {
      setProbe(row.key, { busy: false, failure: outcome.failure });
      return;
    }
    setProbe(row.key, { busy: false, result: outcome.result });
  }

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
    setPoolRows((prev) => [...prev, { key, providerId: "", model: "", weight: "1" }]);
  }

  function removePoolRow(key: string) {
    setPoolRows((prev) => (prev.length === 1 ? prev : prev.filter((row) => row.key !== key)));
  }

  async function save() {
    setSaved(false);

    const payload: Record<string, unknown> = {
      name,
      kind: local ? "local" : kind,
      priority: parseNumberShorthand(priority) ?? 1,
      enabled,
    };

    if (local) {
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
      payload.localModel = wantedModel;
      payload.localType = localType;
      payload.pool = keptPool.map((row, index) => ({
        ...(row.id ? { id: row.id } : {}),
        providerId: row.providerId,
        model: row.model,
        weight: weights[index],
      }));

      // Forced request parameters: the dedicated fields cover the latency
      // knobs; the JSON box carries anything a vendor spells differently.
      let extra: Record<string, unknown> = {};
      if (extraJson.trim()) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(extraJson);
        } catch {
          setError(t("admin.plans.parameters.invalidJson"));
          return;
        }
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          setError(t("admin.plans.parameters.invalidJson"));
          return;
        }
        extra = parsed as Record<string, unknown>;
      }
      const protectedKey = Object.keys(extra).find((key) =>
        (LOCAL_PLAN_PROTECTED_PARAMETERS as readonly string[]).includes(key),
      );
      if (protectedKey) {
        setError(t("admin.plans.parameters.protectedKey", { key: protectedKey }));
        return;
      }
      const temperatureValue = parseNumberShorthand(temperature);
      const topPValue = parseNumberShorthand(topP);
      const maxTokensValue = parseNumberShorthand(maxTokens);
      if (temperatureValue !== null && temperatureValue < 0) {
        setError(t("admin.plans.parameters.temperatureInvalid"));
        return;
      }
      if (topPValue !== null && (topPValue < 0 || topPValue > 1)) {
        setError(t("admin.plans.parameters.topPInvalid"));
        return;
      }
      if (maxTokensValue !== null && (!Number.isInteger(maxTokensValue) || maxTokensValue <= 0)) {
        setError(t("admin.plans.parameters.maxTokensInvalid"));
        return;
      }
      payload.parameters = buildLocalPlanParameters({
        reasoningEffort,
        thinkingType,
        temperature: temperatureValue,
        topP: topPValue,
        maxTokens: maxTokensValue,
        extra,
      });
    } else {
      // A row the operator added and never filled in is not an address; one with
      // a host but no address is a mistake worth naming.
      const kept = rows.filter((row) => row.host.trim() || row.baseUrl.trim());
      if (kept.length === 0) {
        setError(t("admin.plans.upstreams.required"));
        return;
      }
      const incomplete = kept.findIndex((row) => !row.baseUrl.trim());
      if (incomplete !== -1) {
        setError(t("admin.plans.upstreams.incomplete", { index: incomplete + 1 }));
        return;
      }

      // `POST` still has to carry a top-level address; `baseUrl` has always
      // meant the catch-all's, so it is derived from that row rather than
      // invented here.
      const primary = kept.find((row) => !normalizeHost(row.host)) ?? kept[0];
      payload.baseUrl = primary.baseUrl.trim();
      payload.upstreams = kept.map((row) => ({
        ...(row.id ? { id: row.id } : {}),
        host: row.host.trim(),
        baseUrl: row.baseUrl.trim(),
        ...(row.probePath.trim() ? { probePath: row.probePath.trim() } : {}),
      }));
      // Blank key in edit mode means "keep the stored one".
      if (apiKey || !editing) payload.apiKey = apiKey;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        editing ? `/api/admin/plans/${plan!.id}` : "/api/admin/plans",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json();
      if (!data.ok) {
        const base = apiErrorMessage(t, data.error?.code, data.error?.message);
        // `bad_request` maps to a fixed sentence; include the server's
        // validation detail so a rejected pool row says which one and why.
        const detail =
          data.error?.code === "bad_request" && data.error?.message
            ? String(data.error.message)
            : "";
        setError(detail ? `${base} ${detail}` : base);
        return;
      }
      setSaved(true);
      onSaved?.();
      router.refresh();
    } catch {
      setError(t("common.networkError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className={localOnly ? "" : "grid grid-cols-2 gap-4"}>
        <Input
          label={localOnly ? t("admin.plans.otherName") : t("admin.plans.name")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        {!localOnly && (
          <Select
            id="plan-kind"
            label={t("admin.plans.kind")}
            labelHint={t("admin.plans.kind.hint")}
            value={kind}
            onChange={(e) => setKind(e.target.value as PlanKind)}
          >
            {PLAN_KINDS.filter((value) => value !== "local").map((value) => (
              <option key={value} value={value}>
                {t(`admin.plans.kind.${value}`)}
              </option>
            ))}
          </Select>
        )}
      </div>

      {local ? (
        <>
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

          <div className="space-y-3 rounded-md border border-border p-3">
            <p className="flex items-center gap-1 text-sm font-medium text-foreground">
              {t("admin.plans.parameters.title")}
              <InfoHint
                text={t("admin.plans.parameters.hint")}
                label={t("admin.plans.parameters.title")}
              />
            </p>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Select
                  id="plan-reasoning-effort"
                  label={t("admin.plans.parameters.reasoningEffort")}
                  labelHint={t("admin.plans.parameters.reasoningEffort.hint")}
                  value={reasoningCustom ? "__custom__" : reasoningEffort}
                  onChange={(e) => {
                    if (e.target.value === "__custom__") {
                      setReasoningCustom(true);
                      return;
                    }
                    setReasoningCustom(false);
                    setReasoningEffort(e.target.value);
                  }}
                >
                  <option value="">{t("admin.plans.parameters.unset")}</option>
                  {LOCAL_PLAN_REASONING_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                  <option value="__custom__">
                    {t("admin.plans.parameters.reasoningCustom")}
                  </option>
                </Select>
                {reasoningCustom && (
                  <Input
                    id="plan-reasoning-effort-custom"
                    className="mt-2 font-mono"
                    value={reasoningEffort}
                    onChange={(e) => setReasoningEffort(e.target.value)}
                    placeholder={t("admin.plans.parameters.reasoningCustomPlaceholder")}
                    spellCheck={false}
                  />
                )}
              </div>

              <Select
                id="plan-thinking-type"
                label={t("admin.plans.parameters.thinkingType")}
                labelHint={t("admin.plans.parameters.thinkingType.hint")}
                value={thinkingType}
                onChange={(e) => setThinkingType(e.target.value)}
              >
                <option value="">{t("admin.plans.parameters.unset")}</option>
                {LOCAL_PLAN_THINKING_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`admin.plans.parameters.thinkingType.${type}`)}
                  </option>
                ))}
              </Select>

              <NumericInput
                id="plan-temperature"
                allowBlank
                label={t("admin.plans.parameters.temperature")}
                value={parseNumberShorthand(temperature)}
                onChange={(value) =>
                  setTemperature(value === null ? "" : String(value))
                }
              />
              <NumericInput
                id="plan-top-p"
                allowBlank
                label={t("admin.plans.parameters.topP")}
                value={parseNumberShorthand(topP)}
                onChange={(value) => setTopP(value === null ? "" : String(value))}
              />
              <NumericInput
                id="plan-max-tokens"
                allowBlank
                integer
                label={t("admin.plans.parameters.maxTokens")}
                value={parseNumberShorthand(maxTokens)}
                onChange={(value) =>
                  setMaxTokens(value === null ? "" : String(value))
                }
              />
            </div>

            <Textarea
              id="plan-extra-params"
              label={t("admin.plans.parameters.extra")}
              labelHint={t("admin.plans.parameters.extra.hint")}
              value={extraJson}
              onChange={(e) => setExtraJson(e.target.value)}
              rows={3}
              spellCheck={false}
            />
          </div>
        </>
      ) : (
        <>
          <div>
            <p className="flex items-center gap-1 text-sm font-medium text-foreground">
              {t("admin.plans.upstreams")}
              <InfoHint
                text={
                  <>
                    {t("admin.plans.upstreams.hint")}
                    <br />
                    {t("admin.plans.baseUrl.hint")}
                  </>
                }
                label={t("admin.plans.upstreams")}
              />
            </p>
          </div>

          <div className="space-y-3">
            {rows.map((row, index) => {
              const probe = probes[row.key] ?? EMPTY_PROBE;
              const host = normalizeHost(row.host);
              return (
                <div key={row.key} className="space-y-3 rounded-md border border-border p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="grid flex-1 grid-cols-2 gap-3">
                      <Input
                        label={t("admin.plans.upstream.host")}
                        labelHint={t("admin.plans.upstream.host.hint")}
                        value={row.host}
                        onChange={(e) => updateRow(row.key, { host: e.target.value })}
                        placeholder="agent.example.com"
                        spellCheck={false}
                      />
                      <Input
                        label={t("admin.plans.upstream.baseUrl")}
                        value={row.baseUrl}
                        onChange={(e) => updateRow(row.key, { baseUrl: e.target.value })}
                        placeholder="https://agent.minimax.cn"
                        spellCheck={false}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="mt-6 shrink-0"
                      disabled={rows.length === 1}
                      aria-label={t("admin.plans.upstream.remove")}
                      title={t("admin.plans.upstream.remove")}
                      onClick={() => removeRow(row.key)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>

                  {/* What a client is actually configured with. Derived from the
                      row so an operator never has to assemble the URL by hand. */}
                  <p className="text-xs text-muted-foreground">
                    {host
                      ? t("admin.plans.upstream.clientUrl", { url: `https://${host}/v1` })
                      : t("admin.plans.upstream.catchAll")}
                  </p>

                  <div className="space-y-2">
                    <Textarea
                      label={t("admin.plans.probePath")}
                      labelHint={t("admin.plans.probePath.hint")}
                      value={row.probePath}
                      onChange={(e) => updateRow(row.key, { probePath: e.target.value })}
                      rows={1}
                      spellCheck={false}
                      placeholder={DEFAULT_PROBE_PATH}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      loading={probe.busy}
                      onClick={() => probeRow(row)}
                    >
                      <Activity className="mr-1.5 h-4 w-4" />
                      {t("admin.plans.probe")}
                    </Button>
                  </div>

                  {probe.failure && <ProbeFailureText failure={probe.failure} />}
                  {probe.result && <ProbeResult result={probe.result} />}

                  <p className="text-xs text-muted-foreground">
                    {index + 1} / {rows.length}
                  </p>
                </div>
              );
            })}
          </div>

          <Button type="button" variant="outline" size="sm" onClick={addRow}>
            <Plus className="mr-1.5 h-4 w-4" />
            {t("admin.plans.upstream.add")}
          </Button>

          <Input
            label={
              editing
                ? `${t("admin.plans.apiKey")} (${t("admin.providers.edit.leaveBlank")})`
                : t("admin.plans.apiKey")
            }
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={editing ? "••••••" : ""}
          />
        </>
      )}

      <div className="grid grid-cols-2 gap-4">
        <NumericInput
          allowBlank
          label={t("admin.plans.priority")}
          labelHint={t("admin.plans.priority.hint")}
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
