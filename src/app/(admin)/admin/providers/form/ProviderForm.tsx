"use client";

/**
 * src/app/(admin)/admin/providers/form/ProviderForm.tsx
 *
 * The provider form, rendered once.
 *
 * Both modals used to spell this out in full — the same fields, in two orders,
 * with two different field sets. That is what let the edit modal hide the API
 * key in advanced mode and what left `headers` editable only at creation. The
 * order below is the one both use now; the two remaining differences are slots
 * rather than copies.
 *
 * Slots, not forks:
 *  - `aboveFields` — the create-only template picker, which edits the same
 *    values through `form.patch`.
 *  - `models*` — how the model list is refreshed and labelled, which is the one
 *    thing that genuinely differs (create fetches with the typed-in key, edit
 *    fetches with the stored one).
 */
import type { ReactNode } from "react";
import { Input } from "@/components/ui/Input";
import { NumericInput } from "@/components/ui/NumericInput";
import { parseNumberShorthand } from "@/lib/format/number";
import { InfoHint } from "@/components/ui/InfoHint";
import { Switch } from "@/components/ui/Switch";
import { useT } from "@/components/i18n/I18nProvider";
import { ProviderModeSwitch } from "@/app/(admin)/admin/providers/ProviderModeSwitch";
import {
  ProviderSurfaceRoutes,
  ProviderUpstreamDialects,
} from "@/app/(admin)/admin/providers/ProviderSurfaceRoutes";
import { ProviderInterfacesList } from "@/app/(admin)/admin/providers/ProviderInterfacesList";
import { ProviderModelsEditor } from "@/app/(admin)/admin/providers/ProviderModelsEditor";
import type { ProviderModelRow } from "@/app/(admin)/admin/providers/model-rows";
import type { ProviderForm } from "./use-provider-form";

export function ProviderForm({
  form,
  aboveFields,
  modelsActions,
  modelsHint,
  modelsLabelHint,
  newRowDefaults,
  apiKeyPlaceholder,
  baseUrlRequired = true,
  apiKeyRequired = true,
}: {
  form: ProviderForm;
  /** Inserted before the provider's own fields (the template picker). */
  aboveFields?: ReactNode;
  modelsActions?: ReactNode;
  /** Dynamic feedback under the model editor (fetch status); static
   *  explanations belong in `modelsLabelHint`, not printed on screen. */
  modelsHint?: ReactNode;
  modelsLabelHint?: ReactNode;
  newRowDefaults?: { contextLength: number; maxOutputTokens: number };
  apiKeyPlaceholder?: string;
  /** Edit never demands them: a stored key stays valid when the field is blank. */
  baseUrlRequired?: boolean;
  apiKeyRequired?: boolean;
}) {
  const t = useT();
  const {
    values,
    patch,
    setFaces,
    setModelRows,
    setTextSpecs,
    setRoutes,
    setUpstreamDialects,
    protocolMode,
    setProtocolMode,
    specVerdict,
  } = form;

  return (
    <>
      <ProviderModeSwitch
        mode={protocolMode}
        onChange={setProtocolMode}
        interfaceCount={values.textSpecs.length}
      />

      {/*
        Two configurations, two different halves of the same provider.

        Simple: the route table — which surface answers, and how. Advanced: the
        upstream declared on its own, plus the per-interface parameter rules.

        Passthrough is not a third block here: it is a mode on the same switch
        that shows neither half, because it translates nothing at all.

        The halves are alternatives, so neither can contradict the other on
        screen.
      */}
      {protocolMode === "simple" && (
        <ProviderSurfaceRoutes
          routes={values.routes}
          onChange={setRoutes}
          anthropicBaseUrl={values.faces.anthropicBaseUrl}
          onAnthropicBaseUrlChange={(next) => setFaces({ ...values.faces, anthropicBaseUrl: next })}
        />
      )}
      {protocolMode === "advanced" && (
        <>
          <ProviderUpstreamDialects
            dialects={values.upstreamDialects}
            onChange={setUpstreamDialects}
            className="mb-4"
          />
          <ProviderInterfacesList textSpecs={values.textSpecs} onTextSpecsChange={setTextSpecs} />
        </>
      )}

      {aboveFields}

      <div className="grid grid-cols-2 gap-4">
        <Input
          label={t("admin.providers.create.name")}
          value={values.name}
          onChange={(e) => patch({ name: e.target.value })}
          placeholder={t("admin.providers.create.namePlaceholder")}
          required
        />

        <div>
          <label className="mb-1.5 block text-sm font-medium">
            {t("admin.providers.table.kind")}
          </label>
          <select
            value={values.kind}
            onChange={(e) => patch({ kind: e.target.value })}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="openai">openai</option>
            <option value="anthropic">anthropic</option>
            <option value="custom-openai">custom-openai</option>
            <option value="azure">azure</option>
            <option value="gemini">gemini</option>
          </select>
        </div>
      </div>

      <Input
        label={t("admin.providers.create.baseUrl")}
        value={values.baseUrl}
        onChange={(e) => patch({ baseUrl: e.target.value })}
        placeholder="https://api.openai.com/v1"
        required={baseUrlRequired}
      />

      <Input
        label={t("admin.providers.create.realtimeUrl")}
        labelHint={t("admin.providers.create.realtimeUrlHint")}
        value={values.realtimeUrl}
        onChange={(e) => patch({ realtimeUrl: e.target.value })}
        placeholder="wss://api.openai.com/v1/realtime"
      />

      <Input
        label={
          apiKeyRequired
            ? t("admin.providers.create.apiKey")
            : `${t("admin.providers.create.apiKey")} (${t("admin.providers.edit.leaveBlank")})`
        }
        type="password"
        value={values.apiKey}
        onChange={(e) => patch({ apiKey: e.target.value })}
        placeholder={apiKeyPlaceholder ?? "sk-..."}
        required={apiKeyRequired}
      />

      <div className="grid grid-cols-2 gap-4">
        <NumericInput
          allowBlank
          label={t("admin.providers.create.priority")}
          value={parseNumberShorthand(values.priority)}
          onChange={(value) => patch({ priority: value === null ? "" : String(value) })}
        />

        <label htmlFor="provider-enabled" className="flex items-center gap-2 pt-6 text-sm">
          {/* "Is this provider live" is a switch, not a checkbox. */}
          <Switch
            id="provider-enabled"
            checked={values.enabled}
            onCheckedChange={(checked) => patch({ enabled: checked })}
          />
          {t("admin.providers.create.enabled")}
        </label>
      </div>

      {/*
        Headers were create-only. A request header set at creation could not be
        changed afterwards by any UI, because the edit modal had no field for it
        and did not send the key. Both forms now carry it.
      */}
      <div>
        <label className="flex items-center gap-1 text-sm font-medium mb-1.5">
          {t("admin.providers.create.headers")}
          <InfoHint
            text={t("admin.providers.create.headersHint")}
            label={t("admin.providers.create.headers")}
          />
        </label>
        <textarea
          value={values.headers}
          onChange={(e) => patch({ headers: e.target.value })}
          rows={2}
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
          placeholder="api-version: 2024-08-01-preview"
        />
      </div>

      <ProviderModelsEditor
        rows={values.modelRows as ProviderModelRow[]}
        onChange={setModelRows}
        newRowDefaults={newRowDefaults}
        actions={modelsActions}
        hint={modelsHint}
        labelHint={modelsLabelHint}
      />

      {!specVerdict.ok && protocolMode !== "advanced" && (
        <p className="text-sm text-destructive">{specVerdict.errors[0]}</p>
      )}
    </>
  );
}
