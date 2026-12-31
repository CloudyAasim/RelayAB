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
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";
import { parseNumberShorthand } from "@/lib/format/number";
import {
  PLAN_KINDS,
  normalizeHost,
  type PlanKind,
  type PublicPlan,
} from "@/lib/plans/types";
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

interface RowProbe {
  busy: boolean;
  result: ProbeResultData | null;
  /** A failure of the probe *request*, already mapped to a dictionary key. */
  failure: ProbeFailure | null;
}

interface Props {
  /** Present → edit mode (PATCH); absent → create mode (POST). */
  plan?: PublicPlan;
  onSaved?: () => void;
}

/** The rows a plan starts with: its stored upstreams, or one blank row. */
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
      baseUrl: "",
      probePath: DEFAULT_PROBE_PATH,
    },
  ];
}

const EMPTY_PROBE: RowProbe = { busy: false, result: null, failure: null };

/**
 * Editor for one subscription plan.
 *
 * A plan is a table of gateway hosts → vendor addresses, plus the vendor key
 * and the priority. The table exists because a vendor splits its own protocol
 * across hosts — Code traffic goes to `agent.minimax.cn/mavis/…`, plain API
 * traffic to `api.minimax.com` — and the same credential is accepted by one and
 * refused by the other. The probe button sends the *unsaved* values of its own
 * row, so a wrong address or key is caught before the row exists.
 *
 * 其它服务商 records are not plans and are edited on their own tab; this form
 * only handles passthrough subscription plans.
 */
export function PlanForm({ plan, onSaved }: Props) {
  const t = useT();
  const router = useRouter();
  const editing = Boolean(plan);

  const [name, setName] = useState(plan?.name ?? "");
  const [kind, setKind] = useState<PlanKind>(
    plan?.kind && plan.kind !== "local" ? plan.kind : "minimax",
  );
  const [rows, setRows] = useState<UpstreamRow[]>(() => seedRows(plan));
  const [apiKey, setApiKey] = useState("");
  const [priority, setPriority] = useState(String(plan?.priority ?? 1));
  const [enabled, setEnabled] = useState(plan?.enabled ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]> | null>(null);
  const [saved, setSaved] = useState(false);
  const [probes, setProbes] = useState<Record<string, RowProbe>>({});

  // New rows get a key the seeded ones cannot collide with: a stored row's key
  // is its id, and ids come from the server.
  const nextRowKey = useRef(0);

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

  function fieldError(field: string): string | undefined {
    return fieldErrors?.[field]?.[0];
  }

  async function save() {
    setFieldErrors(null);
    setSaved(false);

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

    // `POST` still has to carry a top-level address; `baseUrl` has always meant
    // the catch-all's, so it is derived from that row rather than invented here.
    const primary = kept.find((row) => !normalizeHost(row.host)) ?? kept[0];
    const payload: Record<string, unknown> = {
      name,
      kind,
      priority: parseNumberShorthand(priority) ?? 1,
      enabled,
      baseUrl: primary.baseUrl.trim(),
      upstreams: kept.map((row) => ({
        ...(row.id ? { id: row.id } : {}),
        host: row.host.trim(),
        baseUrl: row.baseUrl.trim(),
        ...(row.probePath.trim() ? { probePath: row.probePath.trim() } : {}),
      })),
    };
    // Blank key in edit mode means "keep the stored one".
    if (apiKey || !editing) payload.apiKey = apiKey;

    setBusy(true);
    setError(null);
    try {
      if (editing) await adminApi.plans.update(plan!.id, payload);
      else await adminApi.plans.create(payload);
      setSaved(true);
      onSaved?.();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        const base = apiErrorMessage(t, err.code, err.message);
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
      <div className="grid grid-cols-2 gap-4">
        <Input
          label={t("admin.plans.name")}
          error={fieldError("name")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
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
      </div>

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

              {/* What a client is actually configured with. Derived from the row
                  so an operator never has to assemble the URL by hand. */}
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
        error={fieldError("apiKey")}
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
        placeholder={editing ? "••••••" : ""}
      />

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
