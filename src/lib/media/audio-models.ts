/**
 * src/lib/media/audio-models.ts
 *
 * Speech models the deployment can actually reach. Used by the assistant's
 * voice input/output path: there is no separate "voice" provider table, the
 * gateway's own media providers that declare `audio.stt` / `audio.tts` specs
 * are the speech models.
 */
import { listMediaProviders } from "@/lib/db/media-providers";
import { isSpecMode } from "./spec";
import { compareText } from "@/lib/utils";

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
