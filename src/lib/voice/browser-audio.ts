/**
 * src/lib/voice/browser-audio.ts
 *
 * Browser-side audio helpers for the assistant's voice input: capture mono
 * 24 kHz PCM16, base64 it for the HTTP transcription route, and play the
 * PCM16 answer the speech route returns.
 *
 * Only touches Web Audio APIs, so it is imported by client components only.
 */
export const VOICE_PCM_SAMPLE_RATE = 24000;

export interface DecodedAudio {
  base64: string;
  bytes: number;
  durationMs: number;
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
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
  targetRate = VOICE_PCM_SAMPLE_RATE,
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

export interface PlaybackHandle {
  stop: () => void;
}

function playOnContext(context: AudioContext, base64: string): PlaybackHandle {
  if (!base64) return { stop: () => {} };
  // iOS refuses to start audio on a context created after an awaited fetch;
  // the caller unlocks this context from the microphone tap.
  void context.resume?.();
  const bytes = base64ToBytes(base64);
  const sampleCount = Math.floor(bytes.length / 2);
  const buffer = context.createBuffer(1, Math.max(1, sampleCount), VOICE_PCM_SAMPLE_RATE);
  const channel = buffer.getChannelData(0);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < sampleCount; i++) {
    channel[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  return {
    stop: () => {
      try {
        source.stop();
      } catch {
        /* already ended */
      }
    },
  };
}

export function playPcm16Base64On(context: AudioContext, base64: string): PlaybackHandle {
  return playOnContext(context, base64);
}
