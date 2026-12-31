"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Input, Textarea } from "@/components/ui/Input";
import { NumericInput } from "@/components/ui/NumericInput";
import { parseNumberShorthand } from "@/lib/format/number";
import { Select } from "@/components/ui/Select";
import { FormFooter, FormStatus } from "@/components/ui/FormStatus";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { Badge } from "@/components/ui/Badge";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";
import {
  MEDIA_PROVIDER_UI_MODES,
  mediaCapabilityForModel,
  type MediaProviderMode,
  type MediaSpec,
} from "@/lib/media/spec";
import {
  MediaModelsEditor,
  modelRowsProblem,
  modelsFromRows,
  rowsFromModels,
  type MediaModelRow,
} from "./MediaModelsEditor";
import { Save } from "lucide-react";

export interface MediaTemplate {
  id: string;
  name: string;
  baseUrl: string;
  models: Record<string, unknown>;
  specs: MediaSpec[];
}

export type { MediaProviderMode };

export interface MediaProviderRow {
  id: string;
  name: string;
  baseUrl: string;
  enabled: boolean;
  priority: number;
  mode?: MediaProviderMode;
  presetId?: string;
  passthroughPaths?: string[];
  models: Record<string, unknown>;
  specs: unknown[];
}

interface Props {
  /** Present → edit mode (PATCH); absent → create mode (POST). */
  provider?: MediaProviderRow;
  /** Built-in vendor templates, used by preset mode and as custom starting points. */
  templates?: MediaTemplate[];
  onSaved?: () => void;
}

/**
 * Editor for one media provider.
 *
 * The simple path is a template + a structured model table. The advanced path
 * (custom declarative specs) remains available as its own mode, so every
 * capability the engine supports is still reachable without putting JSON in
 * front of an operator who only wants to add a model.
 */
export function MediaProviderForm({ provider, templates = [], onSaved }: Props) {
  const t = useT();
  const router = useRouter();
  const editing = Boolean(provider);

  const initialTemplateId = templates.some((tpl) => tpl.id === provider?.presetId)
    ? provider!.presetId!
    : templates[0]?.id || "";
  // Creating a media provider starts in custom protocol mode; preset and
  // passthrough are explicit choices.
  const initialMode: MediaProviderMode = provider?.mode ?? "custom";

  const [name, setName] = useState(provider?.name ?? "");
  const [baseUrl, setBaseUrl] = useState(
    provider?.baseUrl ?? (editing ? "" : templates[0]?.baseUrl ?? ""),
  );
  const [apiKey, setApiKey] = useState("");
  const [enabled, setEnabled] = useState(provider?.enabled ?? true);
  const [priority, setPriority] = useState(String(provider?.priority ?? 1));
  const [mode, setMode] = useState<MediaProviderMode>(initialMode);
  const [presetId, setPresetId] = useState(initialTemplateId);
  const [passthroughPaths, setPassthroughPaths] = useState(
    (provider?.passthroughPaths ?? []).join("\n"),
  );
  const [modelRows, setModelRows] = useState<MediaModelRow[]>(() =>
    provider
      ? rowsFromModels(provider.models)
      : rowsFromModels(templates[0]?.models ?? {}),
  );
  const [specsText, setSpecsText] = useState(() => {
    if (provider?.specs?.length) return JSON.stringify(provider.specs, null, 2);
    if (templates[0]?.specs?.length) return JSON.stringify(templates[0].specs, null, 2);
    return "[]";
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  /** Per-field sentences from a `validation_failed` envelope, keyed by field name. */
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]> | null>(null);

  const activeTemplate = templates.find((tpl) => tpl.id === presetId) ?? null;

  const currentSpecs = useMemo<MediaSpec[]>(() => {
    if (mode === "preset") return activeTemplate?.specs ?? [];
    if (mode === "custom") {
      try {
        const parsed: unknown = JSON.parse(specsText);
        return Array.isArray(parsed) ? (parsed as MediaSpec[]) : [];
      } catch {
        return [];
      }
    }
    return [];
  }, [mode, activeTemplate, specsText]);

  function loadTemplate(templateId: string, opts: { models?: boolean } = {}): void {
    const tpl = templates.find((row) => row.id === templateId);
    if (!tpl) return;
    setPresetId(templateId);
    setSpecsText(JSON.stringify(tpl.specs, null, 2));
    if (!baseUrl.trim()) setBaseUrl(tpl.baseUrl);
    if (opts.models) setModelRows(rowsFromModels(tpl.models));
  }

  function switchToCustomFromTemplate(): void {
    const tpl = activeTemplate ?? templates[0];
    if (tpl) setSpecsText(JSON.stringify(tpl.specs, null, 2));
    setMode("custom");
  }

  /** Add every model named by the current specs that the table does not have. */
  function importModelsFromSpecs(): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(specsText);
    } catch {
      setError(t("admin.mediaProviders.specsInvalidJson"));
      return;
    }
    const specs = Array.isArray(parsed) ? (parsed as Array<{ models?: unknown }>) : [];
    const names = new Set<string>();
    for (const spec of specs) {
      if (!Array.isArray(spec.models)) continue;
      for (const model of spec.models) {
        if (typeof model === "string" && model.trim()) names.add(model.trim());
      }
    }
    const existing = new Set(modelRows.map((row) => row.clientId.trim()));
    const added: MediaModelRow[] = [...names]
      .filter((model) => !existing.has(model))
      .map((model, index) => ({
        key: `import-${modelRows.length}-${index}-${model}`,
        clientId: model,
        upstreamId: model,
        pricePerItem: 0,
        enabled: true,
      }));
    if (added.length === 0) {
      setError(t("admin.mediaProviders.modelsImportNone"));
      return;
    }
    setError(null);
    setModelRows([...modelRows, ...added]);
  }

  /** The first sentence the server wrote about one field, if it wrote any. */
  function fieldError(field: string): string | undefined {
    return fieldErrors?.[field]?.[0];
  }

  /** Field sentences with no input of their own in this form. */
  const otherFieldErrors = Object.entries(fieldErrors ?? {}).filter(
    ([field]) => !["name", "baseUrl", "apiKey", "priority"].includes(field),
  );

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    setFieldErrors(null);
    try {
      const problem = modelRowsProblem(modelRows);
      if (problem === "empty") {
        setError(t("admin.mediaProviders.modelsEmptyId"));
        return;
      }
      if (problem?.startsWith("duplicate:")) {
        setError(
          t("admin.mediaProviders.modelsDuplicate", { model: problem.slice("duplicate:".length) }),
        );
        return;
      }
      if (problem === "negative") {
        setError(t("admin.mediaProviders.modelsNegativePrice"));
        return;
      }

      let specs: unknown[] | undefined;
      if (mode === "custom") {
        try {
          const parsed: unknown = JSON.parse(specsText);
          if (!Array.isArray(parsed)) {
            setError(t("admin.mediaProviders.specsInvalidJson"));
            return;
          }
          specs = parsed;
        } catch {
          setError(t("admin.mediaProviders.specsInvalidJson"));
          return;
        }
      }
      if (mode === "preset" && !activeTemplate) {
        setError(t("admin.mediaProviders.presetRequired"));
        return;
      }

      const payload: Record<string, unknown> = {
        name,
        baseUrl,
        enabled,
        priority: parseNumberShorthand(priority) ?? 1,
        mode,
        ...(mode === "preset" ? { presetId } : {}),
        ...(mode === "custom" ? { specs } : {}),
        ...(mode === "passthrough"
          ? {
              passthroughPaths: passthroughPaths
                .split("\n")
                .map((value) => value.trim())
                .filter(Boolean),
            }
          : {}),
        models: modelsFromRows(modelRows),
      };
      // Blank key in edit mode means "keep the stored one": the credential is
      // only ever written, never read back into the form.
      if (apiKey || !editing) payload.apiKey = apiKey;

      // The route still dry-runs the specs and answers with the shared
      // envelope; `apiFetch` turns a failure into an `ApiClientError`, so the
      // code is localized here and any field sentences land on their fields.
      if (editing) await adminApi.mediaProviders.update(provider!.id, payload);
      else await adminApi.mediaProviders.create(payload);
      setSaved(true);
      onSaved?.();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(apiErrorMessage(t, err.code, err.message));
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
          label={t("admin.mediaProviders.name")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          error={fieldError("name")}
        />
        <Select
          id="media-provider-mode"
          label={t("admin.mediaProviders.mode")}
          value={mode}
          onChange={(e) => setMode(e.target.value as MediaProviderMode)}
          labelHint={t(`admin.mediaProviders.mode.${mode}Body`)}
        >
          {MEDIA_PROVIDER_UI_MODES.map((value) => (
            <option key={value} value={value}>
              {t(`admin.mediaProviders.mode.${value}`)}
            </option>
          ))}
        </Select>
      </div>

      <Input
        label={t("admin.mediaProviders.baseUrl")}
        value={baseUrl}
        onChange={(e) => setBaseUrl(e.target.value)}
        placeholder="https://api.example.com"
        error={fieldError("baseUrl")}
      />

      <Input
        label={
          editing
            ? `${t("admin.mediaProviders.apiKey")} (${t("admin.providers.edit.leaveBlank")})`
            : t("admin.mediaProviders.apiKey")
        }
        type="password"
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
        error={fieldError("apiKey")}
        placeholder={editing ? "••••••" : ""}
      />

      <div className="grid grid-cols-2 gap-4">
        <NumericInput
          allowBlank
          label={t("admin.mediaProviders.priority")}
          value={parseNumberShorthand(priority)}
          onChange={(value) => setPriority(value === null ? "" : String(value))}
          error={fieldError("priority")}
        />
        <label
          htmlFor="media-provider-enabled"
          className="flex items-center gap-2 pt-6 text-sm"
        >
          <Switch
            id="media-provider-enabled"
            checked={enabled}
            onCheckedChange={setEnabled}
          />
          {t("dashboard.status.enabled")}
        </label>
      </div>

      {mode === "preset" && (
        <div className="space-y-3 rounded-md border border-border p-3">
          <Select
            id="media-provider-preset"
            label={t("admin.mediaProviders.preset")}
            value={presetId}
            onChange={(e) => loadTemplate(e.target.value)}
            labelHint={t("admin.mediaProviders.presetHint")}
          >
            {templates.length === 0 && <option value="">—</option>}
            {templates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.name}
              </option>
            ))}
          </Select>
          {activeTemplate && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{t("admin.mediaProviders.presetCapabilities")}</span>
              {[...new Set(activeTemplate.specs.map((spec) => spec.capability))].map((cap) => (
                <Badge key={cap} tone="primary">
                  {cap}
                </Badge>
              ))}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => loadTemplate(presetId, { models: true })}
              >
                {t("admin.mediaProviders.presetLoadModels")}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={switchToCustomFromTemplate}>
                {t("admin.mediaProviders.presetEditAdvanced")}
              </Button>
            </div>
          )}
        </div>
      )}

      {mode === "custom" && (
        <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium text-foreground">
                {t("admin.mediaProviders.specs")}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("admin.mediaProviders.specsHint")}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={importModelsFromSpecs}
            >
              {t("admin.mediaProviders.modelsImport")}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="media-provider-specs-template"
              className="shrink-0 text-xs text-muted-foreground"
            >
              {t("admin.mediaProviders.specsTemplate")}
            </label>
            <Select
              id="media-provider-specs-template"
              value=""
              onChange={(e) => {
                if (e.target.value) loadTemplate(e.target.value);
              }}
              className="h-8 w-auto max-w-full min-w-[12rem] py-1 text-xs"
            >
              <option value="">{t("admin.mediaProviders.specsTemplatePlaceholder")}</option>
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </Select>
          </div>

          <Textarea
            value={specsText}
            onChange={(e) => setSpecsText(e.target.value)}
            rows={12}
            spellCheck={false}
            aria-label={t("admin.mediaProviders.specs")}
            className="bg-background font-mono text-xs leading-relaxed"
          />
        </div>
      )}

      {mode === "passthrough" && (
        <Textarea
          label={t("admin.mediaProviders.passthroughPaths")}
          labelHint={t("admin.mediaProviders.passthroughPaths.hint")}
          value={passthroughPaths}
          onChange={(e) => setPassthroughPaths(e.target.value)}
          rows={3}
          spellCheck={false}
          placeholder={"/v1/videos\n/v1/images/edits"}
        />
      )}

      <MediaModelsEditor
        rows={modelRows}
        onChange={setModelRows}
        capabilityOf={(clientId) => mediaCapabilityForModel(currentSpecs, clientId)}
      />

      <FormStatus error={error} saved={saved} savedText={t("admin.mediaProviders.saved")} />
      {otherFieldErrors.length > 0 && (
        <ul className="list-disc pl-4 text-xs text-destructive">
          {otherFieldErrors.map(([field, messages]) => (
            <li key={field}>
              {field}: {messages.join("; ")}
            </li>
          ))}
        </ul>
      )}

      <FormFooter>
        <Button type="button" loading={busy} onClick={save}>
          <Save className="mr-1.5 h-4 w-4" />
          {t("common.save")}
        </Button>
      </FormFooter>
    </div>
  );
}
