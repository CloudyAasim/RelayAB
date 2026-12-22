"use client";

/**
 * Assistant settings → Realtime.
 *
 * The voice mode can use the deployment's Realtime endpoint through the
 * assistant credential (account), through a pasted relay key (gateway), or a
 * custom upstream Realtime WebSocket.
 */
import { useId } from "react";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { useT } from "@/components/i18n/I18nProvider";
import { ModelCombobox } from "./ModelCombobox";
import type { AssistantRealtimeInput } from "@/lib/assistant/realtime-config";

export interface RealtimeDraft {
  enabled: boolean;
  mode: "account" | "gateway" | "custom";
  baseUrl: string;
  apiKey: string;
  hasApiKey: boolean;
  model: string;
  voice: string;
}

function hasAnyValue(draft: RealtimeDraft): boolean {
  return Boolean(
    draft.mode === "custom" && draft.baseUrl.trim()
      ? true
      : draft.model.trim() || draft.baseUrl.trim() || draft.apiKey.trim() || draft.voice.trim(),
  );
}

export function realtimePayload(draft: RealtimeDraft): AssistantRealtimeInput | null {
  if (!draft.enabled && !hasAnyValue(draft)) return null;
  return {
    enabled: draft.enabled,
    mode: draft.mode,
    baseUrl: draft.baseUrl.trim() || null,
    ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
    model: draft.model.trim(),
    voice: draft.voice.trim() || null,
  };
}

export function RealtimeSettingsFields({
  value,
  onChange,
  accountModels,
}: {
  value: RealtimeDraft;
  onChange: (next: RealtimeDraft) => void;
  /** Deployment models the account may call, offered on account/gateway modes. */
  accountModels: string[];
}) {
  const t = useT();
  const id = useId();
  const patch = (next: Partial<RealtimeDraft>) => onChange({ ...value, ...next });
  const deploymentMode = value.mode !== "custom";

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 rounded-md border border-border p-2.5">
        <label htmlFor={`${id}-enabled`} className="text-sm font-medium text-foreground">
          {t("assistant.settings.realtime.enabled")}
        </label>
        <Switch
          id={`${id}-enabled`}
          checked={value.enabled}
          onCheckedChange={(checked) => patch({ enabled: checked })}
        />
      </div>

      <Select
        id={`${id}-mode`}
        label={t("assistant.settings.realtime.mode")}
        value={value.mode}
        onChange={(e) =>
          patch({ mode: e.target.value as RealtimeDraft["mode"] })
        }
      >
        <option value="account">{t("assistant.settings.realtime.modeAccount")}</option>
        <option value="gateway">{t("assistant.settings.realtime.modeGateway")}</option>
        <option value="custom">{t("assistant.settings.realtime.modeCustom")}</option>
      </Select>

      {deploymentMode ? (
        <ModelCombobox
          id={`${id}-model`}
          label={t("assistant.settings.realtime.model")}
          customLabel={t("assistant.settings.modelCustom")}
          placeholder="model-name"
          value={value.model}
          options={accountModels}
          onChange={(next) => patch({ model: next })}
        />
      ) : (
        <>
          <Input
            id={`${id}-base-url`}
            label={t("assistant.settings.realtime.baseUrl")}
            placeholder="wss://api.openai.com/v1/realtime"
            value={value.baseUrl}
            onChange={(e) => patch({ baseUrl: e.target.value })}
          />
          <Input
            id={`${id}-model`}
            label={t("assistant.settings.realtime.model")}
            placeholder="gpt-4o-realtime-preview"
            value={value.model}
            onChange={(e) => patch({ model: e.target.value })}
          />
        </>
      )}

      {value.mode !== "account" && (
        <Input
          id={`${id}-key`}
          label={
            value.mode === "gateway"
              ? t("assistant.settings.realtime.relayKey")
              : t("assistant.settings.realtime.apiKey")
          }
          type="password"
          autoComplete="off"
          value={value.apiKey}
          placeholder={
            value.hasApiKey
              ? t("assistant.settings.media.keyStored")
              : value.mode === "gateway"
                ? "sk-relay-..."
                : "sk-..."
          }
          onChange={(e) => patch({ apiKey: e.target.value })}
        />
      )}

      <Input
        id={`${id}-voice`}
        label={t("assistant.settings.realtime.voice")}
        placeholder={t("assistant.settings.realtime.voicePlaceholder")}
        value={value.voice}
        onChange={(e) => patch({ voice: e.target.value })}
      />
    </div>
  );
}
