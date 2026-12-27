/**
 * src/lib/assistant/media-runtime.ts
 *
 * Runs media requests against a user's own assistant media providers. The
 * declarative specs come from the built-in template the provider was created
 * from; the user's vendor key is decrypted by the engine, exactly like the
 * deployment's media providers. Nothing here touches the deployment's quota —
 * the user is paying their own vendor.
 */
import { decryptSecret } from "../crypto/secrets";
import { resolveMediaTemplate } from "../media/seeds";
import { buildMediaScope, executeMedia, type MediaExecuteResult } from "../media/engine";
import type { MediaCapability, MediaProvider } from "../media/spec";
import type { CatalogueVoice } from "../media/voices";
import {
  resolveAssistantMediaModel,
  templateSpecFor,
  type AssistantMediaModel,
  type AssistantMediaProviderStored,
} from "./media-config";

export interface AssistantMediaTarget {
  provider: AssistantMediaProviderStored;
  model: AssistantMediaModel;
}

export function resolveAssistantMediaTarget(
  providers: readonly AssistantMediaProviderStored[] | undefined,
  requestedModel: string,
): AssistantMediaTarget | null {
  if (!providers || providers.length === 0) return null;
  const found = resolveAssistantMediaModel(providers, requestedModel);
  if (!found) return null;
  return { provider: found.provider, model: found.model };
}

/** Enabled local display names, for listings and error messages. */
export function assistantMediaModelNames(
  providers: readonly AssistantMediaProviderStored[] | undefined,
): string[] {
  if (!providers) return [];
  const names: string[] = [];
  for (const provider of providers) {
    for (const model of provider.models) {
      if (model.enabled) names.push(model.name);
    }
  }
  return names;
}

export function assistantMediaProviderList(
  providers: readonly AssistantMediaProviderStored[] | undefined,
): Array<{
  provider: string;
  name: string;
  model: string;
  capability: MediaCapability;
  authMode: string;
}> {
  if (!providers) return [];
  const out: Array<{
    provider: string;
    name: string;
    model: string;
    capability: MediaCapability;
    authMode: string;
  }> = [];
  for (const provider of providers) {
    for (const model of provider.models) {
      if (!model.enabled) continue;
      out.push({
        provider: provider.name,
        name: model.name,
        model: model.upstreamId,
        capability: model.capability,
        authMode: provider.authMode ?? "key",
      });
    }
  }
  return out;
}

function syntheticProvider(provider: AssistantMediaProviderStored): MediaProvider {
  const template = resolveMediaTemplate(provider.templateId);
  const models: MediaProvider["models"] = {};
  for (const model of provider.models) {
    models[model.upstreamId] = {
      upstreamId: model.upstreamId,
      pricePerItem: 0,
      enabled: model.enabled,
    };
  }
  const now = new Date().toISOString();
  return {
    id: `assistant-media:${provider.id}`,
    name: provider.name,
    baseUrl: provider.baseUrl,
    encryptedApiKey: provider.encryptedApiKey,
    enabled: true,
    priority: 0,
    mode: "custom",
    presetId: "",
    passthroughPaths: [],
    models,
    specs: template?.specs ?? [],
    createdAt: now,
    updatedAt: now,
  };
}

export async function runAssistantMediaRequest(args: {
  target: AssistantMediaTarget;
  capability: MediaCapability;
  input: Record<string, unknown>;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<MediaExecuteResult> {
  const { provider, model } = args.target;
  const spec = templateSpecFor(provider.templateId, args.capability, model.upstreamId);
  if (!spec) {
    return {
      ok: false,
      error: {
        status: 400,
        code: "capability_not_supported",
        message: `媒体服务商「${provider.name}」的模板不支持 ${args.capability}`,
      },
    };
  }
  if (!assistantMediaKeyPresent(provider)) {
    return {
      ok: false,
      error: {
        status: 409,
        code: "assistant_media_key_missing",
        message: `媒体服务商「${provider.name}」的密钥无法读取，请在助手设置中重新填写。`,
      },
    };
  }
  const synthetic = syntheticProvider(provider);
  try {
    return await executeMedia({
      spec,
      provider: synthetic,
      input: buildMediaScope({ ...args.input, model: model.upstreamId }),
      ...(args.signal ? { signal: args.signal } : {}),
      ...(args.fetchImpl ? { fetchImpl: args.fetchImpl } : {}),
    });
  } catch (err) {
    return {
      ok: false,
      error: {
        status: 502,
        code: "assistant_media_failed",
        message: err instanceof Error ? err.message : String(err),
      },
    };
  }
}

/** Voices declared by the templates of the user's enabled speech models. */
export function assistantMediaVoices(
  providers: readonly AssistantMediaProviderStored[] | undefined,
): CatalogueVoice[] {
  if (!providers) return [];
  const out: CatalogueVoice[] = [];
  for (const provider of providers) {
    for (const model of provider.models) {
      if (!model.enabled || model.capability !== "audio.tts") continue;
      const spec = templateSpecFor(provider.templateId, "audio.tts", model.upstreamId);
      for (const entry of spec?.voices?.declared ?? []) {
        const id = typeof entry?.id === "string" ? entry.id.trim() : "";
        if (!id) continue;
        const name = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : null;
        const description =
          typeof entry.description === "string" && entry.description.trim()
            ? entry.description.trim()
            : null;
        out.push({
          id,
          name,
          description,
          models: [model.name],
          source: "declared",
          narrowedBy: "declared",
          provider: provider.name,
        });
      }
    }
  }
  return out;
}

/** Decrypt a provider's stored key, or null when missing/corrupt. */
export function assistantMediaDecryptedKey(
  provider: AssistantMediaProviderStored,
): string | null {
  if (!provider.encryptedApiKey) return null;
  try {
    const plain = decryptSecret(provider.encryptedApiKey);
    return plain || null;
  } catch {
    return null;
  }
}

/** Whether a provider's stored key can be decrypted (guards corrupt rows). */
export function assistantMediaKeyPresent(provider: AssistantMediaProviderStored): boolean {
  return assistantMediaDecryptedKey(provider) !== null;
}
