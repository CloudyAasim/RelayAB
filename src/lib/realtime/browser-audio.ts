/**
 * src/lib/realtime/browser-audio.ts
 *
 * Browser-side audio helpers for the Realtime test tab: decode an uploaded
 * file to 24 kHz mono PCM16 and play PCM16 chunks returned by the server.
 * Only touches Web Audio APIs, so it is imported by client components only.
 */
import {
  base64ToBytes,
  bytesToBase64,
  REALTIME_PCM_SAMPLE_RATE,
} from "./client-protocol";

export interface DecodedAudio {
  base64: string;
  bytes: number;
  durationMs: number;
}

export async function decodeAudioFileToPcm16(file: Blob): Promise<DecodedAudio> {
  const AudioCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) throw new Error("Web Audio API is not available in this browser");
  const context = new AudioCtor();
  try {
    const raw = await file.arrayBuffer();
    const decoded = await context.decodeAudioData(raw.slice(0));
    const channels = decoded.numberOfChannels;
    const mono = new Float32Array(decoded.length);
    for (let c = 0; c < channels; c++) {
      const data = decoded.getChannelData(c);
      for (let i = 0; i < decoded.length; i++) mono[i] += data[i] / channels;
    }

    let samples = mono;
    if (decoded.sampleRate !== REALTIME_PCM_SAMPLE_RATE) {
      const targetLength = Math.max(
        1,
        Math.round((decoded.length * REALTIME_PCM_SAMPLE_RATE) / decoded.sampleRate),
      );
      const OfflineCtor =
        window.OfflineAudioContext ??
        (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
          .webkitOfflineAudioContext;
      if (!OfflineCtor) throw new Error("OfflineAudioContext is not available in this browser");
      const offline = new OfflineCtor(1, targetLength, REALTIME_PCM_SAMPLE_RATE);
      const buffer = offline.createBuffer(1, decoded.length, decoded.sampleRate);
      buffer.copyToChannel(mono, 0);
      const source = offline.createBufferSource();
      source.buffer = buffer;
      source.connect(offline.destination);
      source.start();
      const rendered = await offline.startRendering();
      samples = rendered.getChannelData(0);
    }

    const pcm = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const sample = Math.max(-1, Math.min(1, samples[i]));
      pcm[i] = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
    }
    const bytes = new Uint8Array(pcm.buffer);
    return {
      base64: bytesToBase64(bytes),
      bytes: bytes.length,
      durationMs: Math.round((samples.length / REALTIME_PCM_SAMPLE_RATE) * 1000),
    };
  } finally {
    void context.close?.();
  }
}

/**
 * Convert mono float samples captured from the microphone into 24 kHz PCM16
 * base64. Recording raw PCM avoids MediaRecorder codec differences on mobile
 * browsers (webm vs mp4) and avoids decodeAudioData refusing a just-recorded
 * clip.
 */
export function float32ToPcm16Base64(
  samples: Float32Array,
  sampleRate: number,
  targetRate = REALTIME_PCM_SAMPLE_RATE,
): DecodedAudio {
  let mono = samples;
  if (sampleRate !== targetRate && samples.length > 0) {
    const outLength = Math.max(1, Math.round((samples.length * targetRate) / sampleRate));
    const resampled = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const src = (i * sampleRate) / targetRate;
      const i0 = Math.min(samples.length - 1, Math.floor(src));
      const i1 = Math.min(samples.length - 1, i0 + 1);
      const frac = src - i0;
      resampled[i] = samples[i0] + (samples[i1] - samples[i0]) * frac;
    }
    mono = resampled;
  }
  const pcm = new Int16Array(mono.length);
  for (let i = 0; i < mono.length; i++) {
    const sample = Math.max(-1, Math.min(1, mono[i]));
    pcm[i] = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
  }
  const bytes = new Uint8Array(pcm.buffer);
  return {
    base64: bytesToBase64(bytes),
    bytes: bytes.length,
    durationMs: Math.round((mono.length / targetRate) * 1000),
  };
}

/** Wrap base64 PCM16 (24 kHz mono) in a minimal WAV container for download. */
export function pcm16Base64ToWavBlob(base64: string): Blob {
  const pcm = base64ToBytes(base64);
  const sampleRate = REALTIME_PCM_SAMPLE_RATE;
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + pcm.length, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, pcm.length, true);
  return new Blob([header, pcm.slice().buffer], { type: "audio/wav" });
}

export interface PlaybackHandle {
  stop: () => void;
}

function playOnContext(
  context: AudioContext,
  base64: string,
  closeOnEnd: boolean,
): PlaybackHandle {
  if (!base64) return { stop: () => {} };
  // Mobile browsers start a fresh context suspended until resumed; playback
  // after an async response would otherwise stay silent.
  void context.resume?.();
  const bytes = base64ToBytes(base64);
  const sampleCount = Math.floor(bytes.length / 2);
  const buffer = context.createBuffer(1, Math.max(1, sampleCount), REALTIME_PCM_SAMPLE_RATE);
  const channel = buffer.getChannelData(0);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < sampleCount; i++) {
    channel[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.onended = () => {
    if (closeOnEnd) void context.close?.();
  };
  source.start();
  return {
    stop: () => {
      try {
        source.stop();
      } catch {
        /* already ended */
      }
      if (closeOnEnd) void context.close?.();
    },
  };
}

/**
 * Play base64 PCM16 (24 kHz mono) through the browser. Returns a handle so a
 * second response or a stop button can interrupt playback.
 */
export function playPcm16Base64(base64: string): PlaybackHandle {
  const AudioCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor || !base64) return { stop: () => {} };
  return playOnContext(new AudioCtor(), base64, true);
}

/**
 * Play on a context that was already unlocked by a user gesture and stays
 * alive across turns. iOS Safari refuses to start audio on a context created
 * after an awaited fetch, which is exactly when a Realtime reply arrives.
 */
export function playPcm16Base64On(context: AudioContext, base64: string): PlaybackHandle {
  return playOnContext(context, base64, false);
}
