/**
 * src/lib/realtime/audio.ts
 *
 * Small PCM / WAV helpers for the gateway's Realtime audio pipeline.
 *
 * Realtime clients speak pcm16, mono, 24 kHz, base64-encoded on both the input
 * buffer and the output audio deltas. Media STT vendors want a container (we
 * wrap the pcm16 buffer as WAV), and media TTS vendors answer WAV/MP3/etc at
 * their own sample rate (we decode WAV and resample to 24 kHz).
 */
export const REALTIME_SAMPLE_RATE = 24000;

export function decodeBase64(value: string): Buffer | null {
  const cleaned = value.trim();
  if (!cleaned) return null;
  if (!/^[A-Za-z0-9+/=\s]+$/.test(cleaned)) return null;
  try {
    return Buffer.from(cleaned, "base64");
  } catch {
    return null;
  }
}

/** Wrap mono 16-bit little-endian PCM in a WAV container. */
export function pcm16ToWav(pcm: Buffer, sampleRate = REALTIME_SAMPLE_RATE): Buffer {
  const dataSize = pcm.length;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, pcm]);
}

/** Wrap pcm16 as a data URL for the media transcription handler. */
export function pcm16WavDataUrl(pcm: Buffer, sampleRate = REALTIME_SAMPLE_RATE): string {
  return `data:audio/wav;base64,${pcm16ToWav(pcm, sampleRate).toString("base64")}`;
}

export interface WavPcm {
  sampleRate: number;
  pcm: Buffer; // mono 16-bit little-endian, original sample rate
}

/** Decode a PCM WAV (8/16/24/32-bit int or 32-bit float) to mono pcm16. */
export function parseWav(bytes: Uint8Array): WavPcm | null {
  const buf = Buffer.from(bytes);
  if (buf.length < 44) return null;
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    return null;
  }
  let offset = 12;
  let format = 0;
  let channels = 0;
  let sampleRate = 0;
  let bits = 0;
  let dataStart = -1;
  let dataSize = 0;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt " && body + 16 <= buf.length) {
      format = buf.readUInt16LE(body);
      channels = buf.readUInt16LE(body + 2);
      sampleRate = buf.readUInt32LE(body + 4);
      bits = buf.readUInt16LE(body + 14);
      if (format === 0xfffe && body + 26 <= buf.length) {
        format = buf.readUInt16LE(body + 24);
      }
    } else if (id === "data") {
      dataStart = body;
      dataSize = Math.min(size, buf.length - body);
      break;
    }
    offset = body + size + (size % 2);
  }
  if (dataStart < 0 || channels < 1 || sampleRate <= 0 || bits <= 0) return null;
  const bytesPerSample = Math.ceil(bits / 8);
  if (![1, 2, 3, 4].includes(bytesPerSample)) return null;
  const frameBytes = bytesPerSample * channels;
  if (frameBytes === 0) return null;
  const frames = Math.floor(dataSize / frameBytes);
  const out = Buffer.alloc(frames * 2);
  const readSample = (at: number): number => {
    if (format === 3 && bits === 32) return buf.readFloatLE(at);
    if (bits === 8) return (buf.readUInt8(at) - 128) / 128;
    if (bits === 16) return buf.readInt16LE(at) / 32768;
    if (bits === 24) {
      const v = buf.readIntLE(at, 3);
      return v / 8388608;
    }
    if (bits === 32) return buf.readInt32LE(at) / 2147483648;
    return 0;
  };
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      sum += readSample(dataStart + i * frameBytes + c * bytesPerSample);
    }
    const sample = Math.max(-1, Math.min(1, sum / channels));
    out.writeInt16LE(Math.round(sample * 32767), i * 2);
  }
  return { sampleRate, pcm: out };
}

/** Linear-interpolation resample of mono pcm16. */
export function resamplePcm16(pcm: Buffer, fromRate: number, toRate = REALTIME_SAMPLE_RATE): Buffer {
  if (fromRate === toRate) return pcm;
  const inFrames = Math.floor(pcm.length / 2);
  if (inFrames === 0) return Buffer.alloc(0);
  const outFrames = Math.max(1, Math.round((inFrames * toRate) / fromRate));
  const out = Buffer.alloc(outFrames * 2);
  for (let i = 0; i < outFrames; i++) {
    const src = (i * fromRate) / toRate;
    const i0 = Math.min(inFrames - 1, Math.floor(src));
    const i1 = Math.min(inFrames - 1, i0 + 1);
    const frac = src - i0;
    const a = pcm.readInt16LE(i0 * 2);
    const b = pcm.readInt16LE(i1 * 2);
    out.writeInt16LE(Math.round(a + (b - a) * frac), i * 2);
  }
  return out;
}

/** Decode WAV from a media TTS result and normalize to mono 24 kHz pcm16. */
export function wavToRealtimePcm(bytes: Uint8Array): Buffer | null {
  const parsed = parseWav(bytes);
  if (!parsed) return null;
  return resamplePcm16(parsed.pcm, parsed.sampleRate, REALTIME_SAMPLE_RATE);
}

/** Normalized RMS (0..1) of a pcm16 chunk, for simple server VAD. */
export function pcm16Rms(bytes: Buffer): number {
  const samples = Math.floor(bytes.length / 2);
  if (samples === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples; i++) {
    const s = bytes.readInt16LE(i * 2) / 32768;
    sum += s * s;
  }
  return Math.sqrt(sum / samples);
}

export function pcm16DurationMs(bytes: Buffer): number {
  return (Math.floor(bytes.length / 2) / REALTIME_SAMPLE_RATE) * 1000;
}

/** Split pcm16 into base64 chunks sized for Realtime audio delta frames. */
export function audioBase64Chunks(pcm: Buffer, chunkBytes = 4096): string[] {
  const out: string[] = [];
  for (let offset = 0; offset < pcm.length; offset += chunkBytes) {
    out.push(pcm.subarray(offset, Math.min(pcm.length, offset + chunkBytes)).toString("base64"));
  }
  return out;
}
