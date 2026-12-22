/**
 * src/lib/realtime/client-protocol.ts
 *
 * Client-side helpers for the Realtime protocol, shared by the test page and
 * the server-side test routes. Pure functions only: no sockets, no node
 * built-ins, so the same code runs in a browser bundle and in a route handler.
 */

export const REALTIME_PCM_SAMPLE_RATE = 24000;

export type RealtimeEvent = Record<string, unknown> & { type?: string };

export function parseRealtimeEvent(raw: string): RealtimeEvent | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as RealtimeEvent;
  } catch {
    return null;
  }
}

export interface RealtimeTurnDetectionInput {
  type: "server_vad";
  threshold?: number;
  prefixPaddingMs?: number;
  silenceDurationMs?: number;
  createResponse?: boolean;
  interruptResponse?: boolean;
}

export interface RealtimeSessionUpdateInput {
  instructions?: string;
  modalities?: string[];
  voice?: string | null;
  model?: string;
  inputAudioFormat?: string;
  outputAudioFormat?: string;
  inputAudioTranscription?: { model?: string; language?: string } | null;
  turnDetection?: RealtimeTurnDetectionInput | null;
}

/** Build the `session.update` event a client sends to configure a session. */
export function buildSessionUpdate(input: RealtimeSessionUpdateInput): Record<string, unknown> {
  const session: Record<string, unknown> = {};
  if (input.instructions !== undefined) session.instructions = input.instructions;
  if (input.modalities !== undefined) session.modalities = input.modalities;
  if (input.voice !== undefined) session.voice = input.voice;
  if (input.model !== undefined) session.model = input.model;
  if (input.inputAudioFormat !== undefined) session.input_audio_format = input.inputAudioFormat;
  if (input.outputAudioFormat !== undefined) session.output_audio_format = input.outputAudioFormat;
  if (input.inputAudioTranscription !== undefined) {
    session.input_audio_transcription = input.inputAudioTranscription;
  }
  if (input.turnDetection !== undefined) {
    session.turn_detection = input.turnDetection
      ? {
          type: "server_vad",
          ...(input.turnDetection.threshold !== undefined
            ? { threshold: input.turnDetection.threshold }
            : {}),
          ...(input.turnDetection.prefixPaddingMs !== undefined
            ? { prefix_padding_ms: input.turnDetection.prefixPaddingMs }
            : {}),
          ...(input.turnDetection.silenceDurationMs !== undefined
            ? { silence_duration_ms: input.turnDetection.silenceDurationMs }
            : {}),
          ...(input.turnDetection.createResponse !== undefined
            ? { create_response: input.turnDetection.createResponse }
            : {}),
          ...(input.turnDetection.interruptResponse !== undefined
            ? { interrupt_response: input.turnDetection.interruptResponse }
            : {}),
        }
      : null;
  }
  return { type: "session.update", session };
}

export function buildUserMessageEvent(text: string): Record<string, unknown> {
  return {
    type: "conversation.item.create",
    item: {
      type: "message",
      role: "user",
      content: [{ type: "input_text", text }],
    },
  };
}

export function buildResponseCreateEvent(opts?: {
  instructions?: string;
  input?: string;
}): Record<string, unknown> {
  if (!opts || (opts.instructions === undefined && opts.input === undefined)) {
    return { type: "response.create" };
  }
  return {
    type: "response.create",
    response: {
      ...(opts.instructions !== undefined ? { instructions: opts.instructions } : {}),
      ...(opts.input !== undefined ? { input: opts.input } : {}),
    },
  };
}

export function buildAudioAppendEvent(audioBase64: string): Record<string, unknown> {
  return { type: "input_audio_buffer.append", audio: audioBase64 };
}

export function buildAudioCommitEvent(): Record<string, unknown> {
  return { type: "input_audio_buffer.commit" };
}

// ---------------------------------------------------------------------------
// base64 / bytes (browser + node safe)
// ---------------------------------------------------------------------------

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function concatBase64Chunks(chunks: readonly string[]): string {
  if (chunks.length === 0) return "";
  if (chunks.length === 1) return chunks[0];
  let total = 0;
  const parts: Uint8Array[] = [];
  for (const chunk of chunks) {
    const bytes = base64ToBytes(chunk);
    parts.push(bytes);
    total += bytes.length;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.length;
  }
  return bytesToBase64(merged);
}

/** Split a base64 PCM payload into chunks of roughly `chunkBytes` bytes. */
export function chunkBase64Pcm(base64: string, chunkBytes = 4096): string[] {
  if (!base64) return [];
  const bytes = base64ToBytes(base64);
  const out: string[] = [];
  const step = Math.max(2, chunkBytes - (chunkBytes % 2));
  for (let offset = 0; offset < bytes.length; offset += step) {
    out.push(bytesToBase64(bytes.subarray(offset, offset + step)));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Event summaries
// ---------------------------------------------------------------------------

export interface RealtimeUsageSummary {
  input: number;
  output: number;
  total: number;
}

export interface RealtimeEventError {
  code: string | null;
  message: string;
  type?: string | null;
}

export interface RealtimeSummary {
  outputText: string;
  transcript: string;
  inputTranscript: string;
  audioBase64: string;
  audioBytes: number;
  usage: RealtimeUsageSummary | null;
  status: string | null;
  responseId: string | null;
  error: RealtimeEventError | null;
  sessionModel: string | null;
  hasResponseCreated: boolean;
  hasResponseDone: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Fold a list of Realtime events into the facts a tester shows: the streamed
 * text/transcript, the audio chunks, usage, status and any error.
 */
export function summarizeRealtimeEvents(events: readonly RealtimeEvent[]): RealtimeSummary {
  let outputText = "";
  let transcript = "";
  let inputTranscript = "";
  const audioChunks: string[] = [];
  let usage: RealtimeUsageSummary | null = null;
  let status: string | null = null;
  let responseId: string | null = null;
  let error: RealtimeEventError | null = null;
  let sessionModel: string | null = null;
  let hasResponseCreated = false;
  let hasResponseDone = false;

  for (const event of events) {
    const type = typeof event.type === "string" ? event.type : "";
    switch (type) {
      case "session.created":
      case "session.updated": {
        const session = asRecord(event.session);
        if (typeof session?.model === "string") sessionModel = session.model;
        break;
      }
      case "response.created":
        hasResponseCreated = true;
        if (typeof event.response_id === "string") responseId = event.response_id;
        break;
      case "response.output_text.delta":
        if (typeof event.delta === "string") outputText += event.delta;
        break;
      case "response.audio_transcript.delta":
        if (typeof event.delta === "string") transcript += event.delta;
        break;
      case "response.audio.delta":
        if (typeof event.delta === "string") audioChunks.push(event.delta);
        break;
      case "conversation.item.input_audio_transcription.completed":
        if (typeof event.transcript === "string") inputTranscript += event.transcript;
        break;
      case "response.done": {
        hasResponseDone = true;
        const response = asRecord(event.response);
        if (!response) break;
        if (typeof response.id === "string") responseId = response.id;
        if (typeof response.status === "string") status = response.status;
        const rawUsage = asRecord(response.usage);
        if (rawUsage) {
          const input = num(rawUsage.input_tokens ?? rawUsage.prompt_tokens);
          const output = num(rawUsage.output_tokens ?? rawUsage.completion_tokens);
          const total = num(rawUsage.total_tokens ?? input + output);
          usage = { input, output, total };
        }
        const output = Array.isArray(response.output) ? response.output : [];
        for (const item of output) {
          const record = asRecord(item);
          const content = Array.isArray(record?.content) ? record.content : [];
          for (const part of content) {
            const p = asRecord(part);
            if (p?.type === "audio" && typeof p.transcript === "string" && !transcript) {
              transcript = p.transcript;
            }
            if (p?.type === "text" && typeof p.text === "string" && !outputText) {
              outputText = p.text;
            }
          }
        }
        break;
      }
      case "error": {
        const inner = asRecord(event.error);
        const code = typeof inner?.code === "string" ? inner.code : null;
        const message =
          typeof inner?.message === "string"
            ? inner.message
            : typeof event.message === "string"
              ? event.message
              : "Realtime error";
        error = {
          code,
          message,
          ...(typeof inner?.type === "string" ? { type: inner.type } : {}),
        };
        break;
      }
      default:
        break;
    }
  }

  const audioBase64 = concatBase64Chunks(audioChunks);
  return {
    outputText,
    transcript,
    inputTranscript,
    audioBase64,
    audioBytes: audioBase64 ? base64ToBytes(audioBase64).length : 0,
    usage,
    status,
    responseId,
    error,
    sessionModel,
    hasResponseCreated,
    hasResponseDone,
  };
}

/** The WebSocket URL for the gateway, with the key in the query for browsers. */
export function realtimeGatewayUrl(
  apiBase: string,
  opts: { model?: string | null; apiKey?: string | null; voice?: string | null },
): string {
  const base = apiBase.trim().replace(/\/+$/, "").replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
  const url = new URL(`${base}/v1/realtime`);
  if (opts.model) url.searchParams.set("model", opts.model);
  if (opts.apiKey) url.searchParams.set("api_key", opts.apiKey);
  if (opts.voice) url.searchParams.set("voice", opts.voice);
  return url.toString();
}
