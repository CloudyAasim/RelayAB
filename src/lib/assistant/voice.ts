/**
 * src/lib/assistant/voice.ts
 *
 * The assistant's plain-HTTP voice bridge:
 *   browser audio → speech-to-text → the normal text assistant → text-to-speech
 *
 * There is no WebSocket and no Realtime event protocol here. The browser
 * records one utterance, posts it to `/api/assistant/voice/transcribe`, sends
 * the transcript through the ordinary `/api/assistant/chat` stream, and posts
 * the finished answer to `/api/assistant/voice/speak` for playback.
 *
 * Speech models come from the user's own assistant media providers first
 * (`audio.stt` / `audio.tts` models configured in assistant settings), then
 * from the deployment's enabled media providers. Both paths use the same
 * media specs the public `/v1/audio/*` routes use, so no second vendor
 * implementation exists.
 */
import { authenticateBearer, reasonToHttp } from "@/lib/auth/apikey";
import { getUserById } from "@/lib/db/users";
import { resolveToolCredential, type AccountCredential } from "@/lib/assistant/credentials";
import { audioDelivery, executeMediaRequest } from "@/lib/media/handler";
import type { MediaResult } from "@/lib/media/engine";
import { discoverAudioModels } from "@/lib/media/audio-models";
import { collectVoiceCatalogue } from "@/lib/media/voices";
import {
  assistantMediaDecryptedKey,
  runAssistantMediaRequest,
  type AssistantMediaTarget,
} from "./media-runtime";
import {
  templateDefaultVoice,
  type AssistantMediaProviderStored,
} from "./media-config";
import type { AssistantSettings } from "./schema";
import { pcm16WavDataUrl, wavToVoicePcm } from "@/lib/voice/audio";

export interface VoiceFailure {
  status: number;
  code: string;
  message: string;
}

export type VoiceTranscribeOutcome =
  | { ok: true; text: string }
  | { ok: false; error: VoiceFailure };

export type VoiceSpeakOutcome =
  | { ok: true; audioBase64: string; contentType: string }
  | { ok: false; error: VoiceFailure };

/** MiniMax rejects an empty voice_id; this one exists on every account's list. */
const FALLBACK_TTS_VOICE = "female-shaonv";

export interface VoiceRequestContext {
  userId: string;
  /** Saved assistant settings; determines account vs key credential mode. */
  settings: AssistantSettings | null;
  /** Per-turn gateway key supplied by the key-path UI, never stored. */
  relayKey?: string;
  signal?: AbortSignal;
}

function failure(status: number, code: string, message: string): VoiceFailure {
  return { status, code, message };
}

/** Find the first enabled speech model in the user's own media providers. */
function assistantSpeechTarget(
  providers: readonly AssistantMediaProviderStored[] | undefined,
  capability: "audio.stt" | "audio.tts",
): AssistantMediaTarget | null {
  for (const provider of providers ?? []) {
    const model = provider.models.find(
      (entry) => entry.enabled && entry.capability === capability,
    );
    if (model) return { provider, model };
  }
  return null;
}

async function accountFromRelayKey(
  relayKey: string | undefined,
  requestedModel: string,
): Promise<{ ok: true; account: AccountCredential } | { ok: false; error: VoiceFailure }> {
  const key = relayKey?.trim();
  if (!key) {
    return {
      ok: false,
      error: failure(
        409,
        "no_credential",
        "语音识别 / 语音合成需要网关凭据：请在助手设置中使用账号身份（开启助手凭据），或填写服务密钥。",
      ),
    };
  }
  const auth = await authenticateBearer({
    authHeader: `Bearer ${key}`,
    requestedModel,
  });
  if (!auth.ok || !auth.key) {
    const http = reasonToHttp(auth.reason);
    return { ok: false, error: failure(http.status, http.code, http.message) };
  }
  const user = auth.user ?? (await getUserById(auth.key.userId));
  if (!user) {
    return {
      ok: false,
      error: failure(403, "user_not_found", "The account owning this key no longer exists"),
    };
  }
  return { ok: true, account: { apiKey: auth.key, user } };
}

/**
 * Resolve a gateway-spending credential for speech calls.
 *
 * The account path uses the assistant's own credential. The key path uses the
 * pasted per-turn relay key. A user whose own media provider is in vendor-key
 * mode does not need either; that is checked by the caller before asking.
 */
async function resolveGatewayAccount(
  ctx: VoiceRequestContext,
  requestedModel: string,
): Promise<{ ok: true; account: AccountCredential } | { ok: false; error: VoiceFailure }> {
  const mode = ctx.settings?.credentialMode === "account" ? "account" : "key";
  const credential = await resolveToolCredential({
    userId: ctx.userId,
    mode,
    ...(ctx.relayKey?.trim() ? { relayKey: ctx.relayKey.trim() } : {}),
  });
  if (credential.kind === "account") return { ok: true, account: credential.account };
  if (credential.kind === "key") {
    return accountFromRelayKey(credential.relayKey, requestedModel);
  }
  return {
    ok: false,
    error: failure(
      409,
      "no_credential",
      credential.reason === "switch_off"
        ? "助手凭据已创建但没有开启，请先在助手设置里开启，或填写服务密钥。"
        : "语音识别 / 语音合成需要网关凭据，请先在助手设置里开启助手凭据，或填写服务密钥。",
    ),
  };
}

function mediaFailure(
  error: { status: number; code: string; message: string },
  capability: "audio.stt" | "audio.tts",
): VoiceFailure {
  const label = capability === "audio.stt" ? "语音识别" : "语音合成";
  return failure(
    error.status >= 400 ? error.status : 502,
    error.code || "voice_media_failed",
    `${label}失败：${error.message}`,
  );
}

function textFromMediaResult(result: MediaResult): string {
  const direct = typeof result.text === "string" ? result.text.trim() : "";
  if (direct) return direct;
  return result.items
    .filter((item) => item.kind === "text")
    .map((item) => item.value)
    .join("")
    .trim();
}

async function bytesFromMediaResult(result: MediaResult): Promise<Uint8Array | null> {
  const delivery = audioDelivery(result, "wav");
  if (!delivery) return null;
  if (delivery.kind === "bytes") return delivery.bytes;
  return new Uint8Array(await new Response(delivery.stream).arrayBuffer());
}

/** Default voice for a TTS call when the client did not pick one. */
async function defaultVoice(
  target: AssistantMediaTarget | null,
  model: string | null,
): Promise<string> {
  if (target) {
    return templateDefaultVoice(target.provider.templateId, "audio.tts") ?? FALLBACK_TTS_VOICE;
  }
  if (model) {
    try {
      const { voices } = await collectVoiceCatalogue();
      const usable = voices.filter(
        (voice) => voice.models === null || voice.models.includes(model),
      );
      if (usable[0]?.id) return usable[0].id;
    } catch {
      // Fall through to the vendor-safe default below.
    }
  }
  return FALLBACK_TTS_VOICE;
}

/** Speech-to-text for one recorded utterance. */
export async function transcribeVoice(args: {
  ctx: VoiceRequestContext;
  /** Base64 PCM16, mono 24 kHz. */
  audioBase64: string;
  language?: string;
}): Promise<VoiceTranscribeOutcome> {
  const pcm = Buffer.from(args.audioBase64, "base64");
  if (pcm.length === 0) {
    return { ok: false, error: failure(400, "empty_audio", "录音内容为空") };
  }
  const dataUrl = pcm16WavDataUrl(pcm);
  const input = (model: string) => ({
    model,
    image: dataUrl,
    extra: {
      audio: dataUrl,
      // Stored copies of media specs written before the template fix map the
      // upload at `$.file`; expose both so both generations upload a real file.
      file: dataUrl,
      filename: "voice.wav",
      ...(args.language ? { language: args.language } : {}),
    },
  });
  const signal = args.ctx.signal;
  const target = assistantSpeechTarget(args.ctx.settings?.mediaProviders, "audio.stt");

  if (target) {
    const { provider, model } = target;
    if (provider.authMode === "gateway") {
      const key = assistantMediaDecryptedKey(provider);
      if (!key) {
        return {
          ok: false,
          error: failure(
            409,
            "assistant_media_key_missing",
            `媒体服务商「${provider.name}」的网关密钥无法读取，请在助手设置中重新填写。`,
          ),
        };
      }
      const account = await accountFromRelayKey(key, model.upstreamId);
      if (!account.ok) return account;
      const outcome = await executeMediaRequest({
        capability: "audio.stt",
        input: input(model.upstreamId),
        apiKey: account.account.apiKey,
        user: account.account.user,
        ...(signal ? { signal } : {}),
      });
      if (!outcome.ok) return { ok: false, error: mediaFailure(outcome.error, "audio.stt") };
      return { ok: true, text: textFromMediaResult(outcome.value.result) };
    }
    if (provider.authMode === "account") {
      const account = await resolveGatewayAccount(args.ctx, model.upstreamId);
      if (!account.ok) return account;
      const outcome = await executeMediaRequest({
        capability: "audio.stt",
        input: input(model.upstreamId),
        apiKey: account.account.apiKey,
        user: account.account.user,
        ...(signal ? { signal } : {}),
      });
      if (!outcome.ok) return { ok: false, error: mediaFailure(outcome.error, "audio.stt") };
      return { ok: true, text: textFromMediaResult(outcome.value.result) };
    }
    if (!assistantMediaDecryptedKey(provider)) {
      return {
        ok: false,
        error: failure(
          409,
          "assistant_media_key_missing",
          `媒体服务商「${provider.name}」的密钥无法读取，请在助手设置中重新填写。`,
        ),
      };
    }
    const outcome = await runAssistantMediaRequest({
      target,
      capability: "audio.stt",
      input: input(model.upstreamId),
      ...(signal ? { signal } : {}),
    });
    if (!outcome.ok) return { ok: false, error: mediaFailure(outcome.error, "audio.stt") };
    return { ok: true, text: textFromMediaResult(outcome.result) };
  }

  const discovered = await discoverAudioModels();
  const model = discovered.stt[0];
  if (!model) {
    return {
      ok: false,
      error: failure(
        409,
        "no_stt_model",
        "还没有可用的语音识别模型：请在媒体服务商中配置 audio.stt，或在助手设置里添加自己的语音模型。",
      ),
    };
  }
  const account = await resolveGatewayAccount(args.ctx, model);
  if (!account.ok) return account;
  const outcome = await executeMediaRequest({
    capability: "audio.stt",
    input: input(model),
    apiKey: account.account.apiKey,
    user: account.account.user,
    ...(signal ? { signal } : {}),
  });
  if (!outcome.ok) return { ok: false, error: mediaFailure(outcome.error, "audio.stt") };
  return { ok: true, text: textFromMediaResult(outcome.value.result) };
}

/** Text-to-speech for one assistant answer, returned as 24 kHz PCM16 base64. */
export async function synthesizeVoice(args: {
  ctx: VoiceRequestContext;
  text: string;
  voice?: string | null;
}): Promise<VoiceSpeakOutcome> {
  const text = args.text.trim();
  if (!text) {
    return { ok: false, error: failure(400, "empty_text", "没有可朗读的内容") };
  }
  const input = (model: string, voice: string | null) => ({
    model,
    input: text,
    responseFormat: "wav",
    ...(voice ? { voice } : {}),
    extra: {
      ...(voice ? { voice } : {}),
      response_format: "wav",
    },
  });
  const signal = args.ctx.signal;
  const target = assistantSpeechTarget(args.ctx.settings?.mediaProviders, "audio.tts");
  let result: MediaResult | null = null;

  if (target) {
    const { provider, model } = target;
    const voice = args.voice?.trim() || (await defaultVoice(target, model.upstreamId));
    if (provider.authMode === "gateway") {
      const key = assistantMediaDecryptedKey(provider);
      if (!key) {
        return {
          ok: false,
          error: failure(
            409,
            "assistant_media_key_missing",
            `媒体服务商「${provider.name}」的网关密钥无法读取，请在助手设置中重新填写。`,
          ),
        };
      }
      const account = await accountFromRelayKey(key, model.upstreamId);
      if (!account.ok) return account;
      const outcome = await executeMediaRequest({
        capability: "audio.tts",
        input: input(model.upstreamId, voice),
        apiKey: account.account.apiKey,
        user: account.account.user,
        ...(signal ? { signal } : {}),
      });
      if (!outcome.ok) return { ok: false, error: mediaFailure(outcome.error, "audio.tts") };
      result = outcome.value.result;
    } else if (provider.authMode === "account") {
      const account = await resolveGatewayAccount(args.ctx, model.upstreamId);
      if (!account.ok) return account;
      const outcome = await executeMediaRequest({
        capability: "audio.tts",
        input: input(model.upstreamId, voice),
        apiKey: account.account.apiKey,
        user: account.account.user,
        ...(signal ? { signal } : {}),
      });
      if (!outcome.ok) return { ok: false, error: mediaFailure(outcome.error, "audio.tts") };
      result = outcome.value.result;
    } else {
      if (!assistantMediaDecryptedKey(provider)) {
        return {
          ok: false,
          error: failure(
            409,
            "assistant_media_key_missing",
            `媒体服务商「${provider.name}」的密钥无法读取，请在助手设置中重新填写。`,
          ),
        };
      }
      const outcome = await runAssistantMediaRequest({
        target,
        capability: "audio.tts",
        input: input(model.upstreamId, voice),
        ...(signal ? { signal } : {}),
      });
      if (!outcome.ok) return { ok: false, error: mediaFailure(outcome.error, "audio.tts") };
      result = outcome.result;
    }
  } else {
    const discovered = await discoverAudioModels();
    const model = discovered.tts[0];
    if (!model) {
      return {
        ok: false,
        error: failure(
          409,
          "no_tts_model",
          "还没有可用的语音合成模型：请在媒体服务商中配置 audio.tts，或在助手设置里添加自己的语音模型。",
        ),
      };
    }
    const account = await resolveGatewayAccount(args.ctx, model);
    if (!account.ok) return account;
    const voice = args.voice?.trim() || (await defaultVoice(null, model));
    const outcome = await executeMediaRequest({
      capability: "audio.tts",
      input: input(model, voice),
      apiKey: account.account.apiKey,
      user: account.account.user,
      ...(signal ? { signal } : {}),
    });
    if (!outcome.ok) return { ok: false, error: mediaFailure(outcome.error, "audio.tts") };
    result = outcome.value.result;
  }

  const bytes = await bytesFromMediaResult(result);
  if (!bytes) {
    return {
      ok: false,
      error: failure(502, "no_audio", "语音合成没有返回可播放的音频"),
    };
  }
  const pcm = wavToVoicePcm(bytes);
  if (!pcm) {
    return {
      ok: false,
      error: failure(
        502,
        "audio_format_unsupported",
        "语音合成返回的音频不是可解码的 WAV",
      ),
    };
  }
  return { ok: true, audioBase64: pcm.toString("base64"), contentType: "audio/pcm;rate=24000" };
}
