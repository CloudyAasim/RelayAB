/**
 * src/lib/assistant/media-config.ts
 *
 * Per-user media providers for the AI assistant.
 *
 * The deployment's media providers are the operator's; an account may also add
 * its own vendors (base URL + key) so the assistant's media tools spend the
 * user's own accounts. Each provider is backed by one of the built-in media
 * templates, whose specs describe the wire format. Models can be enabled or
 * disabled individually and carry a local display name, which is the name the
 * assistant uses when calling a tool — that is what keeps two providers serving
 * the same upstream model id distinguishable.
 */
import { z } from "zod";
import { MEDIA_CAPABILITIES, type MediaCapability, type MediaSpec } from "../media/spec";
import {
  MEDIA_TEMPLATES,
  normalizeMediaTemplateId,
  resolveMediaTemplate,
} from "../media/seeds";

export { normalizeMediaTemplateId };

export const ASSISTANT_MEDIA_AUTH_MODES = ["account", "gateway", "key"] as const;
export type AssistantMediaAuthMode = (typeof ASSISTANT_MEDIA_AUTH_MODES)[number];

/** Capabilities the assistant's media tools can actually call. */
export const ASSISTANT_MEDIA_CAPABILITIES = [
  "image.generate",
  "image.edit",
  "video.generate",
  "audio.tts",
  "audio.stt",
  "audio.translate",
  "music.generate",
] as const;

export const AssistantMediaModelSchema = z.object({
  id: z.string().trim().min(1).max(80),
  /** Local display name; unique across the account's configured models. */
  name: z.string().trim().min(1).max(120),
  /** Upstream model id sent to the vendor. */
  upstreamId: z.string().trim().min(1).max(200),
  capability: z.enum(MEDIA_CAPABILITIES),
  enabled: z.boolean(),
});
export type AssistantMediaModel = z.infer<typeof AssistantMediaModelSchema>;

export const AssistantMediaProviderStoredSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  /** account: gateway account identity; gateway: sk-relay key; key: own vendor. */
  authMode: z.enum(ASSISTANT_MEDIA_AUTH_MODES).default("key"),
  /** Gateway modes: mirror every gateway media model and enable them all. */
  autoSelectAll: z.boolean().default(false),
  templateId: z.string().trim().max(80).default(""),
  baseUrl: z.string().trim().max(500),
  encryptedApiKey: z.string().default(""),
  models: z.array(AssistantMediaModelSchema).max(200).default([]),
});
export type AssistantMediaProviderStored = z.infer<
  typeof AssistantMediaProviderStoredSchema
>;

/** What the settings API accepts for one provider. */
export const AssistantMediaProviderInputSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  /** Omitted = key (the pre-existing shape). */
  authMode: z.enum(ASSISTANT_MEDIA_AUTH_MODES).optional(),
  autoSelectAll: z.boolean().optional(),
  templateId: z.string().trim().max(80).default(""),
  baseUrl: z.string().trim().max(500).default(""),
  /** Blank or omitted keeps the stored key when editing the same auth mode. */
  apiKey: z.string().max(500).optional(),
  models: z.array(AssistantMediaModelSchema).max(200).default([]),
});
export type AssistantMediaProviderInput = z.infer<
  typeof AssistantMediaProviderInputSchema
>;

export interface AssistantMediaProviderPublic {
  id: string;
  name: string;
  authMode: AssistantMediaAuthMode;
  autoSelectAll: boolean;
  templateId: string;
  baseUrl: string;
  hasApiKey: boolean;
  models: AssistantMediaModel[];
}

export interface AssistantMediaTemplateOption {
  id: string;
  name: string;
  baseUrl: string;
  capabilities: MediaCapability[];
  models: Array<{ upstreamId: string; capability: MediaCapability }>;
}

export function templateSpecs(templateId: string): MediaSpec[] | null {
  const template = resolveMediaTemplate(templateId);
  return template ? template.specs : null;
}

export function templateCapabilities(templateId: string): MediaCapability[] {
  const specs = templateSpecs(templateId) ?? [];
  return [...new Set(specs.map((spec) => spec.capability))];
}

export function templateModels(
  templateId: string,
): Array<{ upstreamId: string; capability: MediaCapability }> {
  const template = resolveMediaTemplate(templateId);
  if (!template) return [];
  const out: Array<{ upstreamId: string; capability: MediaCapability }> = [];
  for (const [clientId, raw] of Object.entries(template.models ?? {})) {
    const declared = (raw as { upstreamId?: unknown } | null)?.upstreamId;
    const upstreamId =
      typeof declared === "string" && declared.trim() ? declared.trim() : clientId;
    // A model can speak more than one capability of one protocol (an image
    // model that both generates and edits). Scoped specs take precedence; a
    // model no spec scopes falls back to the template's unscoped specs, which
    // is how a vendor-level template's image models get image.generate while
    // its scoped video/speech models keep their own capability.
    const scoped = template.specs.filter((spec) => spec.models?.includes(clientId));
    const chosen =
      scoped.length > 0
        ? scoped
        : template.specs.filter((spec) => !spec.models || spec.models.length === 0);
    const specs = chosen.length > 0 ? chosen : template.specs.slice(0, 1);
    for (const capability of [...new Set(specs.map((spec) => spec.capability))]) {
      out.push({ upstreamId, capability });
    }
  }
  return out;
}

export function templateDefaultVoice(templateId: string, capability: MediaCapability): string | null {
  const spec = (templateSpecs(templateId) ?? []).find((entry) => entry.capability === capability);
  const declared = spec?.voices?.declared;
  return declared && declared.length > 0 ? declared[0].id : null;
}

export function assistantMediaTemplates(): AssistantMediaTemplateOption[] {
  return Object.entries(MEDIA_TEMPLATES).map(([id, template]) => ({
    id,
    name: template.name,
    baseUrl: template.baseUrl,
    capabilities: templateCapabilities(id),
    models: templateModels(id),
  }));
}

/** Pick the spec a template's model should run through. */
export function templateSpecFor(
  templateId: string,
  capability: MediaCapability,
  upstreamId: string,
): MediaSpec | null {
  const specs = (templateSpecs(templateId) ?? []).filter(
    (spec) => spec.capability === capability,
  );
  if (specs.length === 0) return null;
  const template = resolveMediaTemplate(templateId);
  let clientId = upstreamId;
  if (template) {
    const match = Object.entries(template.models ?? {}).find(
      ([key, raw]) =>
        key === upstreamId ||
        (typeof (raw as { upstreamId?: unknown } | null)?.upstreamId === "string" &&
          (raw as { upstreamId: string }).upstreamId.trim() === upstreamId),
    );
    if (match) clientId = match[0];
  }
  return (
    specs.find((spec) => spec.models?.includes(clientId)) ??
    specs.find((spec) => !spec.models || spec.models.length === 0) ??
    specs[0]
  );
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Validate the user's media provider list. Returns a human-readable problem, or
 * null when valid. Unknown templates, bad URLs and duplicate display names are
 * rejected here so the UI can explain them while the user is still editing.
 */
export function mediaProvidersProblem(
  providers: readonly AssistantMediaProviderInput[],
): string | null {
  if (providers.length > 20) return "最多配置 20 个媒体服务商。";
  const ids = new Set<string>();
  const names = new Map<string, string>();
  for (const provider of providers) {
    const authMode = provider.authMode ?? "key";
    if (ids.has(provider.id)) return `媒体服务商标识重复：${provider.id}`;
    ids.add(provider.id);
    if (!provider.name.trim()) return "媒体服务商名称不能为空。";
    let capabilities: Set<MediaCapability>;
    if (authMode === "key") {
      if (!isHttpUrl(provider.baseUrl)) {
        return `媒体服务商「${provider.name}」的 Base URL 必须是 http(s) 地址。`;
      }
      if (!resolveMediaTemplate(provider.templateId)) {
        return `媒体服务商「${provider.name}」使用了未知的协议模板：${provider.templateId}`;
      }
      capabilities = new Set(templateCapabilities(provider.templateId));
    } else {
      capabilities = new Set<MediaCapability>(ASSISTANT_MEDIA_CAPABILITIES);
    }
    if (provider.models.length === 0 && !(authMode !== "key" && provider.autoSelectAll)) {
      return `媒体服务商「${provider.name}」至少需要一个模型。`;
    }
    for (const model of provider.models) {
      if (!capabilities.has(model.capability)) {
        return authMode === "key"
          ? `模型「${model.name}」的能力 ${model.capability} 不在该服务商的协议模板里。`
          : `模型「${model.name}」的能力 ${model.capability} 不受助手支持。`;
      }
      const key = model.name.trim().toLowerCase();
      const existing = names.get(key);
      if (existing) {
        return `模型显示名称「${model.name}」重复（${existing} 与 ${provider.name}），请重命名其中一个。`;
      }
      names.set(key, provider.name);
    }
  }
  return null;
}

/** Find an enabled model by its local display name (or id) across providers. */
export function resolveAssistantMediaModel(
  providers: readonly AssistantMediaProviderStored[],
  requested: string,
): { provider: AssistantMediaProviderStored; model: AssistantMediaModel } | null {
  const wanted = requested.trim().toLowerCase();
  if (!wanted) return null;
  for (const provider of providers) {
    const model = provider.models.find(
      (entry) =>
        entry.enabled &&
        (entry.name.trim().toLowerCase() === wanted ||
          entry.id.trim().toLowerCase() === wanted),
    );
    if (model) return { provider, model };
  }
  return null;
}
