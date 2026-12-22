"use client";

/**
 * The Realtime switch and the gateway's default models.
 *
 * Realtime is off until an operator turns it on here: a provider without an
 * upstream Realtime address must not silently fall back to the gateway.
 */
import { useState } from "react";
import { CollapsibleCard } from "@/components/ui/CollapsibleCard";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { SwitchField } from "@/components/ui/Switch";
import { useT } from "@/components/i18n/I18nProvider";
import { useSettingsSave } from "@/components/admin/useSettingsSave";

export interface RealtimeSettingsValues {
  enabled?: boolean;
  defaultModel?: string;
  defaultSttModel?: string;
  defaultTtsModel?: string;
}

export interface RealtimeModelOption {
  id: string;
  label?: string;
}

export interface RealtimeAudioModels {
  stt: string[];
  tts: string[];
}

/** The request body for this form, and nothing else. */
export function realtimeSettingsPayload(v: RealtimeSettingsValues): Record<string, unknown> {
  return {
    realtimeEnabled: v.enabled ?? false,
    realtimeDefaultModel: v.defaultModel ?? "",
    realtimeDefaultSttModel: v.defaultSttModel ?? "",
    realtimeDefaultTtsModel: v.defaultTtsModel ?? "",
  };
}

function withCurrent(options: RealtimeModelOption[], current: string): RealtimeModelOption[] {
  if (!current || options.some((option) => option.id === current)) return options;
  return [{ id: current, label: current }, ...options];
}

function withCurrentAudio(options: string[], current: string): string[] {
  if (!current || options.includes(current)) return options;
  return [current, ...options];
}

export function RealtimeSettingsForm({
  initial,
  models,
  audioModels,
  defaultOpen = false,
}: {
  initial: RealtimeSettingsValues;
  models: RealtimeModelOption[];
  audioModels: RealtimeAudioModels;
  /** The settings page folds this card; elsewhere it may be the main content. */
  defaultOpen?: boolean;
}) {
  const t = useT();
  const { save, busy, message } = useSettingsSave();
  const [enabled, setEnabled] = useState(initial.enabled ?? false);
  const [defaultModel, setDefaultModel] = useState(initial.defaultModel ?? "");
  const [defaultSttModel, setDefaultSttModel] = useState(initial.defaultSttModel ?? "");
  const [defaultTtsModel, setDefaultTtsModel] = useState(initial.defaultTtsModel ?? "");

  const modelOptions = withCurrent(models, defaultModel);
  const sttOptions = withCurrentAudio(audioModels.stt, defaultSttModel);
  const ttsOptions = withCurrentAudio(audioModels.tts, defaultTtsModel);

  const meta = enabled
    ? t("admin.settings.realtimeOnMeta", {
        model: defaultModel || t("admin.settings.realtimeNoModel"),
      })
    : t("admin.settings.realtimeOffMeta");

  return (
    <CollapsibleCard
      title={t("admin.settings.realtimeTitle")}
      meta={meta}
      defaultOpen={defaultOpen}
      keepMounted
    >
      <div className="space-y-4">
        <SwitchField
          id="realtime-enabled"
          label={t("admin.settings.realtimeEnabled")}
          description={t("admin.settings.realtimeEnabledHint")}
          checked={enabled}
          onCheckedChange={setEnabled}
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <Select
            label={t("admin.settings.realtimeDefaultModel")}
            hint={t("admin.settings.realtimeDefaultModelHint")}
            value={defaultModel}
            onChange={(e) => setDefaultModel(e.target.value)}
          >
            <option value="">{t("admin.settings.realtimeNoModel")}</option>
            {modelOptions.map((model) => (
              <option key={model.id} value={model.id}>
                {model.label && model.label !== model.id ? `${model.label} (${model.id})` : model.id}
              </option>
            ))}
          </Select>

          <Select
            label={t("admin.settings.realtimeDefaultSttModel")}
            hint={t("admin.settings.realtimeDefaultAudioHint")}
            value={defaultSttModel}
            onChange={(e) => setDefaultSttModel(e.target.value)}
          >
            <option value="">{t("admin.settings.realtimeNoAudioModel")}</option>
            {sttOptions.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </Select>

          <Select
            label={t("admin.settings.realtimeDefaultTtsModel")}
            hint={t("admin.settings.realtimeDefaultAudioHint")}
            value={defaultTtsModel}
            onChange={(e) => setDefaultTtsModel(e.target.value)}
          >
            <option value="">{t("admin.settings.realtimeNoAudioModel")}</option>
            {ttsOptions.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex items-center gap-3">
          <Button
            onClick={() =>
              save(
                realtimeSettingsPayload({
                  enabled,
                  defaultModel,
                  defaultSttModel,
                  defaultTtsModel,
                }),
              )
            }
            disabled={busy}
          >
            {busy ? t("admin.docsSettings.saving") : t("admin.docsSettings.save")}
          </Button>
          {message && (
            <span className={`text-sm ${message.ok ? "text-muted-foreground" : "text-destructive"}`}>
              {message.text}
            </span>
          )}
        </div>
      </div>
    </CollapsibleCard>
  );
}
