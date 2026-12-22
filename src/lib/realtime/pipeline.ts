/**
 * src/lib/realtime/pipeline.ts
 *
 * The media-backed audio I/O for the gateway's realtime pipeline:
 *   pcm16 input → STT media model → text model → TTS media model → pcm16 output.
 *
 * Models are discovered from the enabled spec-mode media providers. A caller
 * can pin `stt_model` / `tts_model` in the WebSocket URL; otherwise the first
 * enabled model serving that capability is used.
 */
import { listMediaProviders } from "@/lib/db/media-providers";
import { audioDelivery, executeMediaRequest } from "@/lib/media/handler";
import { isSpecMode } from "@/lib/media/spec";
import { collectVoiceCatalogue } from "@/lib/media/voices";
import type { ApiKey, User } from "@/lib/db/types";
import { compareText } from "@/lib/utils";
import { pcm16WavDataUrl, wavToRealtimePcm } from "./audio";

export interface RealtimeAudioError {
  code: string;
  message: string;
}

export type RealtimeAudioResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: RealtimeAudioError };

export interface RealtimeAudioIo {
  available: boolean;
  sttModel: string | null;
  ttsModel: string | null;
  transcribe: (args: {
    pcm: Buffer;
    language?: string;
    signal?: AbortSignal;
  }) => Promise<RealtimeAudioResult<string>>;
  synthesize: (args: {
    text: string;
    voice?: string | null;
    signal?: AbortSignal;
  }) => Promise<RealtimeAudioResult<Buffer>>;
}

/** All enabled client models that have a spec for each audio capability. */
export async function discoverAudioModels(): Promise<{ stt: string[]; tts: string[] }> {
  const providers = (await listMediaProviders({ enabledOnly: true })).sort(
    (a, b) => a.priority - b.priority || compareText(a.name, b.name),
  );
  const stt: string[] = [];
  const tts: string[] = [];
  for (const provider of providers) {
    if (!isSpecMode(provider.mode)) continue;
    for (const spec of provider.specs) {
      if (spec.capability !== "audio.stt" && spec.capability !== "audio.tts") continue;
      const candidates =
        spec.models && spec.models.length > 0 ? spec.models : Object.keys(provider.models ?? {});
      const target = spec.capability === "audio.stt" ? stt : tts;
      for (const model of candidates) {
        if (!provider.models?.[model]?.enabled) continue;
        if (!target.includes(model)) target.push(model);
      }
    }
  }
  return { stt, tts };
}

function toBytes(delivery: { kind: "bytes"; bytes: Uint8Array } | { kind: "stream"; stream: ReadableStream<Uint8Array> }): Promise<Uint8Array> | Uint8Array {
  if (delivery.kind === "bytes") return delivery.bytes;
  return new Response(delivery.stream).arrayBuffer().then((buf) => new Uint8Array(buf));
}

export async function createMediaAudioIo(args: {
  apiKey: ApiKey;
  user: User;
  sttModel?: string | null;
  ttsModel?: string | null;
  voice?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<RealtimeAudioIo> {
  const discovered = await discoverAudioModels();
  const sttModel = pickModel(discovered.stt, args.sttModel);
  const ttsModel = pickModel(discovered.tts, args.ttsModel);
  const available = Boolean(sttModel && ttsModel);
  let defaultVoice: string | null | undefined;

  async function resolveDefaultVoice(): Promise<string | null> {
    if (args.voice?.trim()) return args.voice.trim();
    if (defaultVoice !== undefined) return defaultVoice;
    defaultVoice = null;
    try {
      const { voices } = await collectVoiceCatalogue();
      const usable = voices.filter(
        (voice) => voice.models === null || (ttsModel ? voice.models.includes(ttsModel) : true),
      );
      if (usable.length > 0) defaultVoice = usable[0].id;
    } catch {
      defaultVoice = null;
    }
    return defaultVoice;
  }

  return {
    available,
    sttModel,
    ttsModel,
    async transcribe({ pcm, language, signal }) {
      if (!sttModel) {
        return { ok: false, error: { code: "audio_stt_unavailable", message: "No speech-to-text model is configured" } };
      }
      const dataUrl = pcm16WavDataUrl(pcm);
      const outcome = await executeMediaRequest({
        capability: "audio.stt",
        input: {
          model: sttModel,
          image: dataUrl,
          extra: {
            audio: dataUrl,
            // Older stored copies of media specs map the upload at `$.file`
            // (the template uses `$.image`); expose both so deployments whose
            // specs predate the template fix still upload a real file part.
            file: dataUrl,
            filename: "input.wav",
            ...(language ? { language } : {}),
          },
        },
        apiKey: args.apiKey,
        user: args.user,
        ...(signal ? { signal } : {}),
        ...(args.fetchImpl ? { fetchImpl: args.fetchImpl } : {}),
      });
      if (!outcome.ok) {
        return {
          ok: false,
          error: { code: outcome.error.code, message: outcome.error.message },
        };
      }
      return { ok: true, value: outcome.value.result.text ?? "" };
    },
    async synthesize({ text, voice, signal }) {
      if (!ttsModel) {
        return { ok: false, error: { code: "audio_tts_unavailable", message: "No text-to-speech model is configured" } };
      }
      const chosenVoice = voice?.trim() || (await resolveDefaultVoice());
      const outcome = await executeMediaRequest({
        capability: "audio.tts",
        input: {
          model: ttsModel,
          input: text,
          responseFormat: "wav",
          ...(chosenVoice ? { voice: chosenVoice } : {}),
          extra: {
            ...(chosenVoice ? { voice: chosenVoice } : {}),
            response_format: "wav",
          },
        },
        apiKey: args.apiKey,
        user: args.user,
        ...(signal ? { signal } : {}),
        ...(args.fetchImpl ? { fetchImpl: args.fetchImpl } : {}),
      });
      if (!outcome.ok) {
        return {
          ok: false,
          error: { code: outcome.error.code, message: outcome.error.message },
        };
      }
      const delivery = audioDelivery(outcome.value.result, "wav");
      if (!delivery) {
        return { ok: false, error: { code: "no_audio", message: "upstream returned no audio" } };
      }
      const bytes = await toBytes(delivery);
      const pcm = wavToRealtimePcm(bytes);
      if (!pcm) {
        return {
          ok: false,
          error: { code: "audio_format_unsupported", message: "TTS output was not a WAV that could be decoded" },
        };
      }
      return { ok: true, value: pcm };
    },
  };
}

function pickModel(available: readonly string[], requested: string | null | undefined): string | null {
  const wanted = (requested ?? "").trim();
  if (wanted) return available.includes(wanted) ? wanted : null;
  return available[0] ?? null;
}
