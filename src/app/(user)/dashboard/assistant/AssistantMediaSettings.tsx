"use client";

/**
 * Assistant settings → media models.
 *
 * Lets an account add several media providers, enable or disable each model,
 * and rename a model's local display name. The display name is what the
 * assistant calls the model with, so two providers serving the same upstream
 * model id stay distinguishable.
 */
import { useId } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useT } from "@/components/i18n/I18nProvider";
import { Trash2 } from "lucide-react";
import {
  assistantMediaTemplates,
  templateModels,
  type AssistantMediaModel,
  type AssistantMediaProviderInput,
} from "@/lib/assistant/media-config";
import type { MediaCapability } from "@/lib/media/spec";

export interface MediaProviderDraft {
  id: string;
  name: string;
  templateId: string;
  baseUrl: string;
  apiKey: string;
  hasApiKey: boolean;
  models: AssistantMediaModel[];
}

const TEMPLATES = assistantMediaTemplates();

/** Make a display name unique against every model already on the form. */
function uniqueModelName(base: string, used: Set<string>): string {
  const trimmed = base.trim() || "model";
  if (!used.has(trimmed.toLowerCase())) return trimmed;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${trimmed} ${n}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${trimmed} ${Date.now()}`;
}

function usedModelNames(providers: readonly MediaProviderDraft[]): Set<string> {
  return new Set(
    providers.flatMap((provider) => provider.models.map((model) => model.name.trim().toLowerCase())),
  );
}

function newProviderId(): string {
  const raw =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `mp-${raw.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48)}`;
}

export function MediaProvidersEditor({
  value,
  onChange,
}: {
  value: MediaProviderDraft[];
  onChange: (next: MediaProviderDraft[]) => void;
}) {
  const t = useT();
  const baseId = useId();

  const defaults = TEMPLATES[0];

  function addProvider() {
    if (!defaults) return;
    const used = usedModelNames(value);
    const providerName = defaults.name;
    const provider: MediaProviderDraft = {
      id: newProviderId(),
      name: providerName,
      templateId: defaults.id,
      baseUrl: defaults.baseUrl,
      apiKey: "",
      hasApiKey: false,
      models: templateModels(defaults.id).map((model) => ({
        id: `${model.upstreamId}-${Math.random().toString(36).slice(2, 7)}`,
        name: uniqueModelName(model.upstreamId, used),
        upstreamId: model.upstreamId,
        capability: model.capability,
        enabled: true,
      })),
    };
    value.forEach((p) => p.models.forEach((m) => used.add(m.name.trim().toLowerCase())));
    provider.models.forEach((m) => used.add(m.name.trim().toLowerCase()));
    onChange([...value, provider]);
  }

  function updateProvider(id: string, patch: Partial<MediaProviderDraft>) {
    onChange(value.map((provider) => (provider.id === id ? { ...provider, ...patch } : provider)));
  }

  function changeTemplate(provider: MediaProviderDraft, templateId: string) {
    const template = TEMPLATES.find((entry) => entry.id === templateId);
    if (!template) return;
    const used = usedModelNames(value.filter((entry) => entry.id !== provider.id));
    const models = templateModels(templateId).map((model) => ({
      id: `${model.upstreamId}-${Math.random().toString(36).slice(2, 7)}`,
      name: uniqueModelName(`${model.upstreamId} (${provider.name})`, used),
      upstreamId: model.upstreamId,
      capability: model.capability,
      enabled: true,
    }));
    updateProvider(provider.id, {
      templateId,
      baseUrl: template.baseUrl,
      models,
    });
  }

  function updateModel(providerId: string, modelId: string, patch: Partial<AssistantMediaModel>) {
    onChange(
      value.map((provider) =>
        provider.id !== providerId
          ? provider
          : {
              ...provider,
              models: provider.models.map((model) =>
                model.id === modelId ? { ...model, ...patch } : model,
              ),
            },
      ),
    );
  }

  function addModel(provider: MediaProviderDraft) {
    const template = TEMPLATES.find((entry) => entry.id === provider.templateId);
    const capability = template?.capabilities[0] ?? ("image.generate" as MediaCapability);
    const used = usedModelNames(value);
    const id = `custom-${Math.random().toString(36).slice(2, 9)}`;
    updateProvider(provider.id, {
      models: [
        ...provider.models,
        {
          id,
          name: uniqueModelName("new-model", used),
          upstreamId: "",
          capability,
          enabled: true,
        },
      ],
    });
  }

  function removeModel(provider: MediaProviderDraft, modelId: string) {
    updateProvider(provider.id, {
      models: provider.models.filter((model) => model.id !== modelId),
    });
  }

  return (
    <fieldset className="space-y-2.5 border-t border-border pt-3">
      <legend className="text-sm font-medium">{t("assistant.settings.media.title")}</legend>
      <p className="text-xs text-muted-foreground">{t("assistant.settings.media.desc")}</p>

      {value.length === 0 && (
        <p className="rounded-md border border-dashed border-border p-3 text-xs text-muted-foreground">
          {t("assistant.settings.media.empty")}
        </p>
      )}

      {value.map((provider) => {
        const template = TEMPLATES.find((entry) => entry.id === provider.templateId);
        const capabilities = template?.capabilities ?? [];
        return (
          <div key={provider.id} className="space-y-2.5 rounded-md border border-border p-2.5">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                {provider.name || t("assistant.settings.media.provider")}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-muted-foreground hover:text-destructive"
                onClick={() => onChange(value.filter((entry) => entry.id !== provider.id))}
                title={t("assistant.settings.media.removeProvider")}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>

            <Input
              id={`${baseId}-${provider.id}-name`}
              label={t("assistant.settings.media.providerName")}
              value={provider.name}
              onChange={(e) => updateProvider(provider.id, { name: e.target.value })}
            />
            <Select
              id={`${baseId}-${provider.id}-template`}
              label={t("assistant.settings.media.template")}
              value={provider.templateId}
              onChange={(e) => changeTemplate(provider, e.target.value)}
            >
              {TEMPLATES.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </Select>
            <Input
              id={`${baseId}-${provider.id}-base`}
              label={t("assistant.settings.media.baseUrl")}
              value={provider.baseUrl}
              placeholder="https://api.example.com"
              onChange={(e) => updateProvider(provider.id, { baseUrl: e.target.value })}
            />
            <Input
              id={`${baseId}-${provider.id}-key`}
              label={t("assistant.settings.media.apiKey")}
              type="password"
              autoComplete="off"
              value={provider.apiKey}
              placeholder={
                provider.hasApiKey
                  ? t("assistant.settings.media.keyStored")
                  : "sk-..."
              }
              onChange={(e) => updateProvider(provider.id, { apiKey: e.target.value })}
            />

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-muted-foreground">
                  {t("assistant.settings.media.models")}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => addModel(provider)}
                >
                  {t("assistant.settings.media.addModel")}
                </Button>
              </div>
              {provider.models.map((model) => (
                <div
                  key={model.id}
                  className="space-y-1.5 rounded-md border border-border/70 bg-muted/20 p-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-foreground">
                      <input
                        type="checkbox"
                        checked={model.enabled}
                        onChange={(e) =>
                          updateModel(provider.id, model.id, { enabled: e.target.checked })
                        }
                        className="h-3.5 w-3.5 rounded border-input text-primary focus:ring-ring"
                      />
                      <span className="truncate font-mono" title={model.upstreamId}>
                        {model.upstreamId || t("assistant.settings.media.newUpstreamId")}
                      </span>
                    </label>
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                      {model.capability}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeModel(provider, model.id)}
                      aria-label={t("assistant.settings.media.removeModel")}
                      title={t("assistant.settings.media.removeModel")}
                      className="shrink-0 rounded p-1 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Input
                      className="h-8 text-xs"
                      aria-label={t("assistant.settings.media.localName")}
                      placeholder={t("assistant.settings.media.localName")}
                      value={model.name}
                      onChange={(e) =>
                        updateModel(provider.id, model.id, { name: e.target.value })
                      }
                    />
                    <Input
                      className="h-8 font-mono text-xs"
                      aria-label={t("assistant.settings.media.upstreamId")}
                      placeholder="upstream-model"
                      value={model.upstreamId}
                      onChange={(e) =>
                        updateModel(provider.id, model.id, { upstreamId: e.target.value })
                      }
                    />
                  </div>
                  <Select
                    className="h-8 text-xs"
                    aria-label={t("assistant.settings.media.capability")}
                    value={model.capability}
                    onChange={(e) =>
                      updateModel(provider.id, model.id, {
                        capability: e.target.value as MediaCapability,
                      })
                    }
                  >
                    {capabilities.map((capability) => (
                      <option key={capability} value={capability}>
                        {capability}
                      </option>
                    ))}
                  </Select>
                </div>
              ))}
            </div>
          </div>
        );
      })}

      <Button type="button" variant="outline" size="sm" onClick={addProvider}>
        {t("assistant.settings.media.addProvider")}
      </Button>
    </fieldset>
  );
}

export function mediaProvidersPayload(providers: readonly MediaProviderDraft[]): AssistantMediaProviderInput[] {
  return providers.map((provider) => ({
    id: provider.id,
    name: provider.name.trim(),
    templateId: provider.templateId,
    baseUrl: provider.baseUrl.trim(),
    ...(provider.apiKey.trim() ? { apiKey: provider.apiKey.trim() } : {}),
    models: provider.models.map((model) => ({
      id: model.id,
      name: model.name.trim(),
      upstreamId: model.upstreamId.trim(),
      capability: model.capability,
      enabled: model.enabled,
    })),
  }));
}
