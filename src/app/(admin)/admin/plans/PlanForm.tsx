"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Input, Textarea } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { FormFooter, FormStatus } from "@/components/ui/FormStatus";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { useT } from "@/components/i18n/I18nProvider";
import { PLAN_KINDS, type PlanKind, type PublicPlan } from "@/lib/plans/types";
import { Activity, Save } from "lucide-react";
import { ProbeResult, type ProbeResultData } from "./ProbeResult";

interface Props {
  /** Present → edit mode (PATCH); absent → create mode (POST). */
  plan?: PublicPlan;
  onSaved?: () => void;
}

/**
 * Editor for one plan: the base URL, the vendor key, and where to read the
 * account's remaining quota. That is the whole row — a plan has no model table
 * and no pricing, because RelayAB forwards it rather than routing it.
 *
 * The probe button sends the *unsaved* values, so a wrong base URL or key is
 * caught before the row exists.
 */
export function PlanForm({ plan, onSaved }: Props) {
  const t = useT();
  const router = useRouter();
  const editing = Boolean(plan);

  const [name, setName] = useState(plan?.name ?? "");
  const [kind, setKind] = useState<PlanKind>(plan?.kind ?? "minimax");
  const [baseUrl, setBaseUrl] = useState(plan?.baseUrl ?? "");
  const [apiKey, setApiKey] = useState("");
  const [priority, setPriority] = useState(String(plan?.priority ?? 1));
  const [probePath, setProbePath] = useState(plan?.probePath ?? "/v1/token_plan/remains");
  const [enabled, setEnabled] = useState(plan?.enabled ?? true);
  const [busy, setBusy] = useState(false);
  const [probing, setProbing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [probe, setProbe] = useState<ProbeResultData | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);

  async function probeNow() {
    setProbing(true);
    setProbe(null);
    setProbeError(null);
    try {
      const res = await fetch("/api/admin/plans/probe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // The stored key is reused when the box is blank — it never comes
          // back to the browser, so there is nothing to prefill it with.
          ...(plan && !apiKey ? { id: plan.id } : {}),
          baseUrl,
          apiKey,
          probePath,
        }),
      });
      const data = await res.json();
      if (!data.ok && data.error?.code) {
        setProbeError(data.error.message ?? t("admin.plans.probe.failed"));
        return;
      }
      setProbe(data as ProbeResultData);
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : t("common.failed"));
    } finally {
      setProbing(false);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const payload: Record<string, unknown> = {
        name,
        kind,
        baseUrl,
        priority: Number(priority) || 1,
        probePath,
        enabled,
      };
      // Blank key in edit mode means "keep the stored one".
      if (apiKey || !editing) payload.apiKey = apiKey;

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
        setError(data.error?.message ?? t("common.failed"));
        return;
      }
      setSaved(true);
      onSaved?.();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <Input
          label={t("admin.plans.name")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <Select
          id="plan-kind"
          label={t("admin.plans.kind")}
          value={kind}
          onChange={(e) => setKind(e.target.value as PlanKind)}
        >
          {PLAN_KINDS.map((value) => (
            <option key={value} value={value}>
              {t(`admin.plans.kind.${value}`)}
            </option>
          ))}
        </Select>
      </div>

      {/* Under the pair rather than under the select: the note is about the
          kind, but half a column would wrap it into a paragraph nobody reads. */}
      <p className="text-xs text-muted-foreground">{t("admin.plans.kind.hint")}</p>

      <Input
        label={t("admin.plans.baseUrl")}
        hint={t("admin.plans.baseUrl.hint")}
        value={baseUrl}
        onChange={(e) => setBaseUrl(e.target.value)}
        placeholder="https://api.minimax.io"
      />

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

      <div className="grid grid-cols-2 gap-4">
        <Input
          label={t("admin.plans.priority")}
          hint={t("admin.plans.priority.hint")}
          type="number"
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
        />
        <label
          htmlFor="plan-enabled"
          className="flex items-center gap-2 pt-6 text-sm"
        >
          <Switch id="plan-enabled" checked={enabled} onCheckedChange={setEnabled} />
          {t("dashboard.status.enabled")}
        </label>
      </div>

      <Textarea
        label={t("admin.plans.probePath")}
        hint={t("admin.plans.probePath.hint")}
        value={probePath}
        onChange={(e) => setProbePath(e.target.value)}
        rows={1}
        spellCheck={false}
        placeholder="/v1/token_plan/remains"
      />

      <div className="space-y-3">
        <Button type="button" variant="outline" loading={probing} onClick={probeNow}>
          <Activity className="mr-1.5 h-4 w-4" />
          {t("admin.plans.probe")}
        </Button>
        {probeError && <p className="text-sm text-destructive break-words">{probeError}</p>}
        {probe && <ProbeResult result={probe} />}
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