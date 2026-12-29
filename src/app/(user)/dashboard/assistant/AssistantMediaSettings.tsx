"use client";

/**
 * Assistant settings → media models.
 *
 * Lets an account add several media providers, enable or disable each model,
 * and rename a model's local display name. The display name is what the
 * assistant calls the model with, so two providers serving the same upstream
 * model id stay distinguishable.
 *
 * Each provider can call the deployment through the account identity, call it
 * with a gateway key, or talk directly to a vendor with a protocol template —
 * the same three connection choices the assistant's text provider has.
 */
import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useT } from "@/components/i18n/I18nProvider";
import { cn } from "@/lib/utils";
import { useCredentialStore } from "@/lib/assistant/credential-store";
import {
  ASSISTANT_MEDIA_AUTH_MODES,
  ASSISTANT_MEDIA_CAPABILITIES,
  assistantMediaTemplates,
  templateModels,
  type AssistantMediaAuthMode,
  type AssistantMediaModel,
  type AssistantMediaProviderInput,
} from "@/lib/assistant/media-config";
import type { MediaCapability } from "@/lib/media/spec";
import { CredentialNotice } from "./AssistantCredentialNotice";
import { ModelCombobox } from "./ModelCombobox";

export interface MediaProviderDraft {
  id: string;
  name: string;
  authMode: AssistantMediaAuthMode;
  /** Gateway modes: mirror all gateway media models and keep them enabled. */
  autoSelectAll: boolean;
  templateId: string;
  baseUrl: string;
  apiKey: string;
  hasApiKey: boolean;
  models: AssistantMediaModel[];
}

export interface GatewayMediaModelOption {
  id: string;
  capability: string;
}

const TEMPLATES = assistantMediaTemplates();
const DEFAULT_TEMPLATE = TEMPLATES[0];
const GATEWAY_CAPABILITIES = new Set<string>(ASSISTANT_MEDIA_CAPABILITIES);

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

function uniqueRowId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function templateModelsFor(
  templateId: string,
  providerName: string,
  used: Set<string>,
  includeProviderName: boolean,
): AssistantMediaModel[] {
  return templateModels(templateId).map((model) => {
    const base = includeProviderName
      ? `${model.upstreamId} (${providerName || templateId})`
      : model.upstreamId;
    const name = uniqueModelName(base, used);
    used.add(name.toLowerCase());
    return {
      id: uniqueRowId(model.upstreamId),
      name,
      upstreamId: model.upstreamId,
      capability: model.capability,
      enabled: true,
    };
  });
}

function gatewayModelOptions(
  gatewayMediaModels: readonly GatewayMediaModelOption[],
): GatewayMediaModelOption[] {
  const seen = new Map<string, GatewayMediaModelOption>();
  for (const model of gatewayMediaModels) {
    if (!GATEWAY_CAPABILITIES.has(model.capability)) continue;
    if (!seen.has(model.id)) seen.set(model.id, model);
  }
  return [...seen.values()];
}

function gatewayModelsFor(
  providerName: string,
  gatewayMediaModels: readonly GatewayMediaModelOption[],
  used: Set<string>,
  existing: readonly AssistantMediaModel[] = [],
): AssistantMediaModel[] {
  const byUpstream = new Map(
    existing.map((model) => [`${model.upstreamId}::${model.capability}`, model]),
  );
  return gatewayModelOptions(gatewayMediaModels).map((model) => {
    const match = byUpstream.get(`${model.id}::${model.capability}`);
    const name = match
      ? (() => {
          const kept = uniqueModelName(match.name, used);
          used.add(kept.toLowerCase());
          return kept;
        })()
      : (() => {
          const created = uniqueModelName(model.id, used);
          used.add(created.toLowerCase());
          return created;
        })();
    return {
      id: match?.id ?? uniqueRowId(model.id),
      name,
      upstreamId: model.id,
      capability: model.capability as MediaCapability,
      enabled: true,
    };
  });
}

/** The provider every account starts with: this gateway, all media models on. */
export function defaultGatewayMediaProviderDraft(
  gatewayName: string,
  gatewayMediaModels: readonly GatewayMediaModelOption[],
): MediaProviderDraft {
  const name = gatewayName.trim() || "RelayAB";
  return {
    id: "gateway-default",
    name,
    authMode: "account",
    autoSelectAll: true,
    templateId: "",
    baseUrl: "",
    apiKey: "",
    hasApiKey: false,
    models: gatewayModelsFor(name, gatewayMediaModels, new Set()),
  };
}

/** Refresh every auto-select provider against the gateway's current model list. */
export function syncAutoMediaProviders(
  providers: readonly MediaProviderDraft[],
  gatewayMediaModels: readonly GatewayMediaModelOption[],
): MediaProviderDraft[] {
  return providers.map((provider) => {
    if (provider.authMode === "key" || !provider.autoSelectAll) return provider;
    const used = usedModelNames(providers.filter((entry) => entry.id !== provider.id));
    return {
      ...provider,
      models: gatewayModelsFor(provider.name, gatewayMediaModels, used, provider.models),
    };
  });
}

export function MediaProvidersEditor({
  value,
  onChange,
  gatewayName = "",
  gatewayMediaModels = [],
}: {
  value: MediaProviderDraft[];
  onChange: (next: MediaProviderDraft[]) => void;
  /** Gateway name from system settings, applied when a provider calls the gateway. */
  gatewayName?: string;
  /** Models the deployment's gateway currently serves, offered to gateway modes. */
  gatewayMediaModels?: GatewayMediaModelOption[];
}) {
  const t = useT();
  const router = useRouter();
  const baseId = useId();
  const {
    data: credentialState,
    loaded: credentialLoaded,
    refreshing: credentialRefreshing,
    busy: credentialBusy,
    mutate: mutateCredential,
  } = useCredentialStore();
  const accountUsable = Boolean(
    credentialState?.created && credentialState?.enabled,
  );
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  function activateCredential(action: "create" | "enable") {
    void mutateCredential?.(action).then((ok) => {
      if (ok) router.refresh();
    });
  }

  function toggleProvider(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function addProvider() {
    if (!DEFAULT_TEMPLATE) return;
    const used = usedModelNames(value);
    const id = newProviderId();
    const provider: MediaProviderDraft = {
      id,
      name: DEFAULT_TEMPLATE.name,
      authMode: "key",
      autoSelectAll: false,
      templateId: DEFAULT_TEMPLATE.id,
      baseUrl: DEFAULT_TEMPLATE.baseUrl,
      apiKey: "",
      hasApiKey: false,
      models: templateModelsFor(DEFAULT_TEMPLATE.id, DEFAULT_TEMPLATE.name, used, false),
    };
    setExpanded((current) => new Set(current).add(id));
    onChange([...value, provider]);
  }

  function updateProvider(id: string, patch: Partial<MediaProviderDraft>) {
    onChange(value.map((provider) => (provider.id === id ? { ...provider, ...patch } : provider)));
  }

  function changeTemplate(provider: MediaProviderDraft, templateId: string) {
    const template = TEMPLATES.find((entry) => entry.id === templateId);
    if (!template) return;
    const used = usedModelNames(value.filter((entry) => entry.id !== provider.id));
    updateProvider(provider.id, {
      templateId,
      baseUrl: template.baseUrl,
      models: templateModelsFor(templateId, provider.name, used, true),
    });
  }

  function changeAuthMode(provider: MediaProviderDraft, authMode: AssistantMediaAuthMode) {
    if (authMode === provider.authMode) return;
    const used = usedModelNames(value.filter((entry) => entry.id !== provider.id));
    const patch: Partial<MediaProviderDraft> = {
      authMode,
      // The stored key belongs to the connection it was typed for; never carry
      // a vendor key over into the gateway-key field (or the reverse).
      apiKey: "",
      hasApiKey: false,
      ...(authMode !== "key" && gatewayName.trim() ? { name: gatewayName.trim() } : {}),
    };
    if (authMode === "key") {
      patch.autoSelectAll = false;
      const template =
        TEMPLATES.find((entry) => entry.id === provider.templateId) ?? DEFAULT_TEMPLATE;
      if (template) {
        patch.templateId = template.id;
        patch.baseUrl = template.baseUrl;
        patch.models = templateModelsFor(template.id, patch.name ?? provider.name, used, true);
      }
    } else {
      patch.autoSelectAll = true;
      patch.templateId = "";
      patch.baseUrl = "";
      patch.models = gatewayModelsFor(
        patch.name ?? provider.name,
        gatewayMediaModels,
        used,
        provider.authMode !== "key" ? provider.models : [],
      );
    }
    updateProvider(provider.id, patch);
  }

  function toggleAutoSelectAll(provider: MediaProviderDraft, checked: boolean) {
    if (!checked) {
      updateProvider(provider.id, { autoSelectAll: false });
      return;
    }
    const used = usedModelNames(value.filter((entry) => entry.id !== provider.id));
    updateProvider(provider.id, {
      autoSelectAll: true,
      models: gatewayModelsFor(
        provider.name,
        gatewayMediaModels,
        used,
        provider.models,
      ),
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
    const capabilities =
      provider.authMode === "key"
        ? (TEMPLATES.find((entry) => entry.id === provider.templateId)?.capabilities ?? [])
        : [...ASSISTANT_MEDIA_CAPABILITIES];
    const capability = capabilities[0] ?? ("image.generate" as MediaCapability);
    const used = usedModelNames(value);
    updateProvider(provider.id, {
      models: [
        ...provider.models,
        {
          id: uniqueRowId("custom"),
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

  function authModeLabel(mode: AssistantMediaAuthMode): string {
    return mode === "account"
      ? t("assistant.settings.wayAccount")
      : mode === "gateway"
        ? t("assistant.settings.wayGateway")
        : t("assistant.settings.wayOther");
  }

  return (
    <div className="space-y-2.5">
      {value.length === 0 && (
        <p className="rounded-md border border-dashed border-border p-3 text-xs text-muted-foreground">
          {t("assistant.settings.media.empty")}
        </p>
      )}

      {value.map((provider) => {
        const isOpen = expanded.has(provider.id);
        const template = TEMPLATES.find((entry) => entry.id === provider.templateId);
        const capabilities =
          provider.authMode === "key"
            ? (template?.capabilities ?? [])
            : [...ASSISTANT_MEDIA_CAPABILITIES];
        const enabledCount = provider.models.filter((model) => model.enabled).length;
        const summary = [
          authModeLabel(provider.authMode),
          ...(provider.authMode !== "key" && provider.autoSelectAll
            ? [t("assistant.settings.media.autoSelectAllSummary")]
            : []),
          t("assistant.settings.media.modelCount", { n: provider.models.length }),
          ...(provider.authMode === "key" && template ? [template.name] : []),
          ...(provider.models.length > 0 && enabledCount !== provider.models.length
            ? [
                t("assistant.settings.media.enabledCount", {
                  enabled: enabledCount,
                  total: provider.models.length,
                }),
              ]
            : []),
        ].join(" · ");

        return (
          <div key={provider.id} className="rounded-md border border-border">
            <div className="flex items-center gap-1 px-2 py-1.5">
              <button
                type="button"
                onClick={() => toggleProvider(provider.id)}
                aria-expanded={isOpen}
                aria-label={t("assistant.settings.media.toggleProvider")}
                title={t("assistant.settings.media.toggleProvider")}
                className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-left transition-colors hover:bg-muted/40"
              >
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                    !isOpen && "-rotate-90",
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {provider.name || t("assistant.settings.media.provider")}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {summary}
                  </span>
                </span>
              </button>
              {provider.id !== "gateway-default" && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 shrink-0 px-2 text-muted-foreground hover:text-destructive"
                  onClick={() => {
                    setExpanded((current) => {
                      const next = new Set(current);
                      next.delete(provider.id);
                      return next;
                    });
                    onChange(value.filter((entry) => entry.id !== provider.id));
                  }}
                  title={t("assistant.settings.media.removeProvider")}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>

            <div
              hidden={!isOpen}
              className="space-y-2.5 border-t border-border p-2.5"
            >
              <Input
                id={`${baseId}-${provider.id}-name`}
                label={t("assistant.settings.media.providerName")}
                value={provider.name}
                onChange={(e) => updateProvider(provider.id, { name: e.target.value })}
              />

              <Select
                id={`${baseId}-${provider.id}-auth`}
                label={t("assistant.settings.media.authMode")}
                labelHint={
                  <>
                    <span className="block">{t("assistant.settings.wayAccountHint")}</span>
                    <span className="mt-1 block">{t("assistant.settings.wayGatewayHint")}</span>
                    <span className="mt-1 block">{t("assistant.settings.wayKeyHint")}</span>
                  </>
                }
                value={provider.authMode}
                onChange={(e) =>
                  changeAuthMode(provider, e.target.value as AssistantMediaAuthMode)
                }
              >
                {ASSISTANT_MEDIA_AUTH_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {authModeLabel(mode)}
                  </option>
                ))}
              </Select>

              {provider.authMode !== "key" && (
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={provider.autoSelectAll}
                    onChange={(e) => toggleAutoSelectAll(provider, e.target.checked)}
                    className="h-4 w-4 rounded border-input text-primary focus:ring-ring"
                  />
                  {t("assistant.settings.media.autoSelectAll")}
                </label>
              )}

              {provider.authMode === "account" ? (
                accountUsable ? null : (
                  <CredentialNotice
                    loading={!credentialLoaded || credentialRefreshing}
                    text={t("assistant.settings.wayAccountOff")}
                    onCreate={
                      credentialLoaded &&
                      !credentialRefreshing &&
                      !credentialState?.created &&
                      !credentialBusy
                        ? () => activateCredential("create")
                        : undefined
                    }
                    onEnable={
                      credentialLoaded &&
                      !credentialRefreshing &&
                      credentialState?.created &&
                      !credentialState?.enabled &&
                      !credentialBusy
                        ? () => activateCredential("enable")
                        : undefined
                    }
                  />
                )
              ) : provider.authMode === "gateway" ? (
                <Input
                  id={`${baseId}-${provider.id}-gateway-key`}
                  label={t("assistant.settings.media.gatewayKey")}
                  labelHint={t("assistant.settings.wayGatewayHint")}
                  type="password"
                  autoComplete="off"
                  value={provider.apiKey}
                  placeholder={
                    provider.hasApiKey
                      ? t("assistant.settings.media.keyStored")
                      : "sk-relay-..."
                  }
                  onChange={(e) =>
                    updateProvider(provider.id, { apiKey: e.target.value })
                  }
                />
              ) : (
                <>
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
                    placeholder="https://api.example.com/v1"
                    onChange={(e) =>
                      updateProvider(provider.id, { baseUrl: e.target.value })
                    }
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
                    onChange={(e) =>
                      updateProvider(provider.id, { apiKey: e.target.value })
                    }
                  />
                </>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    {t("assistant.settings.media.models")}
                  </p>
                  {!provider.autoSelectAll && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => addModel(provider)}
                    >
                      {t("assistant.settings.media.addModel")}
                    </Button>
                  )}
                </div>
                {provider.models.map((model) => {
                  const suggestions = gatewayMediaModels
                    .filter((entry) => entry.capability === model.capability)
                    .map((entry) => entry.id);
                  return (
                    <div
                      key={model.id}
                      className="space-y-1.5 rounded-md border border-border/70 bg-muted/20 p-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-foreground">
                          <input
                            type="checkbox"
                            checked={model.enabled}
                            disabled={provider.autoSelectAll}
                            onChange={(e) =>
                              updateModel(provider.id, model.id, {
                                enabled: e.target.checked,
                              })
                            }
                            className="h-3.5 w-3.5 rounded border-input text-primary focus:ring-ring disabled:opacity-60"
                          />
                          <span className="truncate font-mono" title={model.upstreamId}>
                            {model.upstreamId ||
                              t("assistant.settings.media.newUpstreamId")}
                          </span>
                        </label>
                        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                          {model.capability}
                        </span>
                        {!provider.autoSelectAll && (
                          <button
                            type="button"
                            onClick={() => removeModel(provider, model.id)}
                            aria-label={t("assistant.settings.media.removeModel")}
                            title={t("assistant.settings.media.removeModel")}
                            className="shrink-0 rounded p-1 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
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
                        {provider.authMode === "key" && (
                          <Input
                            className="h-8 font-mono text-xs"
                            aria-label={t("assistant.settings.media.upstreamId")}
                            placeholder="upstream-model"
                            value={model.upstreamId}
                            onChange={(e) =>
                              updateModel(provider.id, model.id, {
                                upstreamId: e.target.value,
                              })
                            }
                          />
                        )}
                      </div>
                      {provider.authMode !== "key" && !provider.autoSelectAll && (
                        <ModelCombobox
                          id={`${baseId}-${provider.id}-${model.id}-upstream`}
                          label={t("assistant.settings.media.upstreamId")}
                          customLabel={t("assistant.settings.modelCustom")}
                          placeholder="upstream-model"
                          value={model.upstreamId}
                          options={suggestions}
                          onChange={(next) =>
                            updateModel(provider.id, model.id, { upstreamId: next })
                          }
                        />
                      )}
                      <Select
                        className="h-8 text-xs"
                        aria-label={t("assistant.settings.media.capability")}
                        disabled={provider.autoSelectAll}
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
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}

      <Button type="button" variant="outline" size="sm" onClick={addProvider}>
        {t("assistant.settings.media.addProvider")}
      </Button>
    </div>
  );
}

export function mediaProvidersPayload(
  providers: readonly MediaProviderDraft[],
): AssistantMediaProviderInput[] {
  return providers.map((provider) => ({
    id: provider.id,
    name: provider.name.trim(),
    authMode: provider.authMode,
    autoSelectAll: provider.autoSelectAll,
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
