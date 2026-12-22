/**
 * src/lib/realtime/session.ts
 *
 * One Realtime session: the conversation, the events, and the place where a
 * Realtime turn becomes a Responses request (and, when audio is requested, an
 * STT → text → TTS pipeline).
 */

import { proxyResponsesViaDialect } from "../proxy/pivot";
import type { ProxyDeps, ProxyResult } from "../proxy/types";
import type { ApiKey, Provider, User } from "../db/types";
import {
  audioBase64Chunks,
  decodeBase64,
  pcm16DurationMs,
  pcm16Rms,
  REALTIME_SAMPLE_RATE,
} from "./audio";
import type { RealtimeAudioIo } from "./pipeline";
import {
  audioContentPartAdded,
  audioContentPartDone,
  audioDelta,
  audioDone,
  audioTranscriptDelta,
  audioTranscriptDone,
  contentPartAdded,
  contentPartDone,
  conversationItemAudioCreated,
  conversationItemCreated,
  conversationItemDeleted,
  conversationItemInputAudioTranscriptionCompleted,
  conversationItemInputAudioTranscriptionFailed,
  conversationItemTruncated,
  errorEvent,
  inputAudioBufferCleared,
  inputAudioBufferCommitted,
  inputAudioBufferSpeechStarted,
  inputAudioBufferSpeechStopped,
  outputItemAdded,
  outputItemDone,
  outputItemWithContentDone,
  outputTextDelta,
  outputTextDone,
  parseClientEvent,
  pong,
  responseCreated,
  responseDone,
  responseTextDelta,
  responseTextDone,
  responsesRequestFrom,
  sessionCreated,
  sessionUpdated,
  textContentPartAdded,
  textContentPartDone,
  usageFromResponsesEvent,
  type ParsedClientEvent,
  type RealtimeItem,
  type RealtimeSessionState,
  type RealtimeUsage,
} from "./protocol";

/** How a provider for a (possibly changed) model was resolved. */
export interface RealtimeResolution {
  ok: boolean;
  provider?: Provider;
  error?: { code: string; message: string };
}

export interface RealtimeSessionOptions {
  apiKey: ApiKey;
  user: User;
  provider: Provider;
  /** The model the client asked for, in the client's spelling. */
  model: string;
  /** The session id the client sees. */
  sessionId: string;
  /** Send one event to the client. */
  send: (event: Record<string, unknown>) => void;
  /**
   * Resolve the provider for a model.
   *
   * Needed because a client may switch the model mid-session, and a model is
   * not a provider: the row that serves it is looked up again, because the key
   * may not be allowed to use the new one.
   */
  resolve?: (model: string) => Promise<RealtimeResolution>;
  /** Overrides for the upstream call. Tests use it; production does not. */
  deps?: ProxyDeps;
  /** Media-backed STT/TTS pipeline. Absent means text-only realtime. */
  audio?: RealtimeAudioIo | null;
}

/** Largest input audio buffer accepted, matching the 25 MB STT upload limit. */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

function randomId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export class RealtimeSession {
  private readonly options: RealtimeSessionOptions;
  private state: RealtimeSessionState;
  private provider: Provider;
  private inFlight: AbortController | null = null;
  private turn: Promise<void> | null = null;
  private transcribing: Promise<void> | null = null;
  private cancelled = false;
  private audioChunks: Buffer[] = [];
  private audioBytes = 0;
  private streamMs = 0;
  private speechStarted = false;
  private silenceMs = 0;
  /**
   * Outcome of the most recently committed input audio, consumed by the next
   * `response.create`. When the audio could not be turned into text there is
   * nothing to send upstream; calling the text model with an empty input is
   * rejected by providers as an empty message instead of telling the user what
   * actually failed.
   */
  private audioTurnStatus: "ok" | "empty" | "failed" | null = null;
  private audioTurnError: { code: string; message: string } | null = null;

  constructor(options: RealtimeSessionOptions) {
    this.options = options;
    this.provider = options.provider;
    this.state = {
      id: options.sessionId,
      model: options.model,
      instructions: "",
      modalities: ["text"],
      voice: null,
      items: [],
      inputAudioFormat: "pcm16",
      outputAudioFormat: "pcm16",
      inputAudioTranscription: null,
      turnDetection: null,
    };
  }

  /** The session as the client sees it. */
  get snapshot(): RealtimeSessionState {
    return this.state;
  }

  /** The `session.created` event, sent once when the session is established. */
  greet(): void {
    this.options.send(sessionCreated(this.state));
  }

  async handleRaw(raw: string): Promise<void> {
    await this.handleEvent(parseClientEvent(raw));
  }

  async handleEvent(event: ParsedClientEvent): Promise<void> {
    switch (event.kind) {
      case "session.update":
        await this.applySessionUpdate(event);
        return;
      case "conversation.item.create": {
        const item: RealtimeItem = {
          ...event.item,
          id: event.item.id || randomId("item"),
        };
        this.state.items.push(item);
        // A client-supplied text turn is fresh input; an earlier failed audio
        // commit must not block its response.
        if (item.role === "user" && item.text.trim()) {
          this.audioTurnStatus = null;
          this.audioTurnError = null;
        }
        this.options.send(conversationItemCreated(item));
        return;
      }
      case "conversation.item.delete": {
        this.state.items = this.state.items.filter((i) => i.id !== event.itemId);
        this.options.send(conversationItemDeleted(event.itemId));
        return;
      }
      case "conversation.item.truncate": {
        this.options.send(conversationItemTruncated(event.itemId, event.contentIndex));
        return;
      }
      case "input_audio_buffer.append":
        this.appendAudio(event.audio);
        return;
      case "input_audio_buffer.commit":
        this.commitAudio({ autoRespond: false });
        return;
      case "input_audio_buffer.clear":
        this.clearAudioBuffer();
        this.options.send(inputAudioBufferCleared());
        return;
      case "response.create":
        this.turn = this.runResponse(
          {
            ...(event.instructions !== undefined ? { instructions: event.instructions } : {}),
            ...(event.input !== undefined ? { input: event.input } : {}),
          },
          true,
        );
        return;
      case "response.cancel":
        this.cancelled = true;
        this.inFlight?.abort();
        return;
      case "ping":
        this.options.send(pong(event.eventId));
        return;
      case "unsupported":
        this.options.send(errorEvent("invalid_request_error", "unsupported_event", event.message));
        return;
      case "invalid":
        this.options.send(errorEvent("invalid_request_error", event.code, event.message));
        return;
    }
  }

  /** Whether a response is being produced right now. */
  get busy(): boolean {
    return this.inFlight !== null;
  }

  /** Wait until any in-flight transcription and response have finished. */
  async drain(): Promise<void> {
    for (;;) {
      const transcription = this.transcribing;
      const turn = this.turn;
      if (!transcription && !turn) break;
      await Promise.allSettled([transcription, turn]);
      if (this.transcribing === transcription && this.turn === turn) break;
    }
  }

  abort(): void {
    this.cancelled = true;
    this.inFlight?.abort();
  }

  private clearAudioBuffer(): void {
    this.audioChunks = [];
    this.audioBytes = 0;
    this.speechStarted = false;
    this.silenceMs = 0;
  }

  private appendAudio(base64: string): void {
    if (!this.options.audio?.available) {
      this.audioTurnStatus = "failed";
      this.audioTurnError = {
        code: "unsupported_event",
        message:
          "No realtime audio pipeline is configured (speech-to-text and text-to-speech models are required)",
      };
      this.options.send(
        errorEvent(
          "invalid_request_error",
          "unsupported_event",
          "No realtime audio pipeline is configured (speech-to-text and text-to-speech models are required)",
        ),
      );
      return;
    }
    const pcm = decodeBase64(base64);
    if (!pcm || pcm.length === 0) {
      this.options.send(
        errorEvent("invalid_request_error", "invalid_audio", "audio must be base64 pcm16"),
      );
      return;
    }
    if (this.audioBytes + pcm.length > MAX_AUDIO_BYTES) {
      this.options.send(
        errorEvent("invalid_request_error", "audio_too_large", "input audio buffer exceeds 25MB"),
      );
      return;
    }
    this.audioChunks.push(pcm);
    this.audioBytes += pcm.length;
    this.streamMs += pcm16DurationMs(pcm);
    this.runVad(pcm);
  }

  private runVad(chunk: Buffer): void {
    const vd = this.state.turnDetection;
    if (!vd || vd.type !== "server_vad") return;
    const threshold = typeof vd.threshold === "number" ? vd.threshold : 0.5;
    const rms = pcm16Rms(chunk);
    const durationMs = pcm16DurationMs(chunk);
    if (rms >= threshold) {
      if (!this.speechStarted) {
        this.speechStarted = true;
        this.silenceMs = 0;
        this.options.send(inputAudioBufferSpeechStarted(this.streamMs - durationMs));
        if (vd.interruptResponse && this.inFlight) {
          this.cancelled = true;
          this.inFlight.abort();
        }
      } else {
        this.silenceMs = 0;
      }
      return;
    }
    if (!this.speechStarted) return;
    this.silenceMs += durationMs;
    const silenceLimit = typeof vd.silenceDurationMs === "number" ? vd.silenceDurationMs : 500;
    if (this.silenceMs >= silenceLimit) {
      this.options.send(inputAudioBufferSpeechStopped(this.streamMs));
      this.speechStarted = false;
      this.silenceMs = 0;
      this.commitAudio({ autoRespond: vd.createResponse !== false });
    }
  }

  private commitAudio(opts: { autoRespond: boolean }): void {
    if (!this.options.audio?.available) {
      const message =
        "No realtime audio pipeline is configured (speech-to-text and text-to-speech models are required)";
      this.audioTurnStatus = "failed";
      this.audioTurnError = { code: "unsupported_event", message };
      this.options.send(errorEvent("invalid_request_error", "unsupported_event", message));
      return;
    }
    if (this.audioBytes === 0) {
      this.audioTurnStatus = "failed";
      this.audioTurnError = { code: "input_audio_buffer_empty", message: "input audio buffer is empty" };
      this.options.send(
        errorEvent("invalid_request_error", "input_audio_buffer_empty", "input audio buffer is empty"),
      );
      return;
    }
    const pcm = Buffer.concat(this.audioChunks);
    this.audioChunks = [];
    this.audioBytes = 0;
    const itemId = randomId("item");
    const previousItemId =
      this.state.items.length > 0 ? this.state.items[this.state.items.length - 1].id : null;
    this.options.send(inputAudioBufferCommitted(itemId, previousItemId));
    this.options.send(conversationItemAudioCreated(itemId));
    const task = this.transcribeItem(itemId, pcm, opts).finally(() => {
      if (this.transcribing === task) this.transcribing = null;
    });
    this.transcribing = task;
  }

  private async transcribeItem(
    itemId: string,
    pcm: Buffer,
    opts: { autoRespond: boolean },
  ): Promise<void> {
    const audio = this.options.audio;
    if (!audio) return;
    const language = this.state.inputAudioTranscription?.language;
    const result = await audio.transcribe({
      pcm,
      ...(language ? { language } : {}),
    });
    if (!result.ok) {
      this.audioTurnStatus = "failed";
      this.audioTurnError = result.error;
      this.options.send(
        conversationItemInputAudioTranscriptionFailed(
          itemId,
          result.error.code,
          result.error.message,
        ),
      );
      this.options.send(errorEvent("server_error", result.error.code, result.error.message));
      return;
    }
    const transcript = result.value.trim();
    if (!transcript) {
      this.audioTurnStatus = "empty";
      this.audioTurnError = {
        code: "no_speech",
        message: "No speech was recognized; please try again.",
      };
      this.options.send(conversationItemInputAudioTranscriptionCompleted(itemId, ""));
      if (opts.autoRespond) {
        // No explicit response.create will arrive in VAD mode, so report the
        // empty transcription here instead of leaving the client waiting.
        this.audioTurnStatus = null;
        this.audioTurnError = null;
        this.options.send(
          errorEvent("invalid_request_error", "no_speech", "No speech was recognized; please try again."),
        );
      }
      return;
    }
    this.audioTurnStatus = "ok";
    this.audioTurnError = null;
    this.options.send(conversationItemInputAudioTranscriptionCompleted(itemId, transcript));
    this.state.items.push({ id: itemId, role: "user", text: transcript });
    if (opts.autoRespond) {
      this.turn = this.runResponse({}, false);
      await this.turn;
    }
  }

  private async applySessionUpdate(
    event: Extract<ParsedClientEvent, { kind: "session.update" }>,
  ): Promise<void> {
    if (event.model && event.model !== this.state.model) {
      const resolved = this.options.resolve ? await this.options.resolve(event.model) : null;
      if (!resolved || !resolved.ok || !resolved.provider) {
        this.options.send(
          errorEvent(
            "invalid_request_error",
            resolved?.error?.code ?? "model_not_mapped",
            resolved?.error?.message ?? `No provider configured for model '${event.model}'`,
          ),
        );
        return;
      }
      this.provider = resolved.provider;
      this.state.model = event.model;
    }

    if (event.instructions !== undefined) this.state.instructions = event.instructions;
    if (event.voice !== undefined) this.state.voice = event.voice;

    for (const [label, value, field] of [
      ["input_audio_format", event.inputAudioFormat, "inputAudioFormat"],
      ["output_audio_format", event.outputAudioFormat, "outputAudioFormat"],
    ] as const) {
      if (value === undefined) continue;
      if (value !== "pcm16") {
        this.options.send(
          errorEvent(
            "invalid_request_error",
            "unsupported_audio_format",
            `${label} must be pcm16 (24kHz mono PCM16); '${value}' is not served`,
          ),
        );
        continue;
      }
      this.state[field] = value;
    }

    if (event.inputAudioTranscription !== undefined) {
      this.state.inputAudioTranscription = event.inputAudioTranscription;
    }

    if (event.modalities !== undefined) {
      const wantsAudio = event.modalities.some((m) => m === "audio");
      if (wantsAudio && !this.options.audio?.available) {
        this.options.send(
          errorEvent(
            "invalid_request_error",
            "unsupported_modality",
            "Audio modality is not available: configure speech-to-text and text-to-speech media models",
          ),
        );
        this.state.modalities = ["text"];
      } else {
        const filtered = event.modalities.filter((m) => m === "audio" || m === "text");
        this.state.modalities = filtered.length > 0 ? [...new Set(filtered)] : ["text"];
      }
    }

    if (event.turnDetection !== undefined) {
      if (event.turnDetection && !this.options.audio?.available) {
        this.options.send(
          errorEvent(
            "invalid_request_error",
            "unsupported_turn_detection",
            "server_vad requires the audio pipeline (speech-to-text and text-to-speech models)",
          ),
        );
      } else {
        this.state.turnDetection = event.turnDetection;
        this.speechStarted = false;
        this.silenceMs = 0;
      }
    }

    this.options.send(sessionUpdated(this.state));
  }

  private async runResponse(
    overrides?: { instructions?: string; input?: string },
    waitForTranscription = true,
  ): Promise<void> {
    if (waitForTranscription && this.transcribing) {
      await this.transcribing;
    }
    if (this.inFlight) {
      this.options.send(
        errorEvent(
          "invalid_request_error",
          "response_in_progress",
          "A response is already in progress",
        ),
      );
      return;
    }

    const controller = new AbortController();
    this.inFlight = controller;
    this.cancelled = false;
    const responseId = randomId("resp");
    const itemId = randomId("item");
    let text = "";
    const wantAudio = this.state.modalities.includes("audio") && Boolean(this.options.audio?.available);
    const wantText = this.state.modalities.includes("text") || !wantAudio;
    const audioIndex = 0;
    const textIndex = wantAudio ? 1 : 0;
    const audioOutcome = this.audioTurnStatus;
    const audioError = this.audioTurnError;
    this.audioTurnStatus = null;
    this.audioTurnError = null;
    const hasOverrideInput = Boolean(overrides?.input && overrides.input.trim());
    const blockedByAudio =
      !hasOverrideInput && (audioOutcome === "empty" || audioOutcome === "failed");

    try {
      this.options.send(responseCreated(responseId, this.state.model));
      if (blockedByAudio) {
        if (audioOutcome === "empty") {
          this.options.send(
            errorEvent(
              "invalid_request_error",
              audioError?.code ?? "no_speech",
              audioError?.message ?? "No speech was recognized; please try again.",
            ),
          );
        }
        this.options.send(responseDone(responseId, this.state.model, null, "failed"));
        return;
      }
      this.options.send(outputItemAdded(responseId, itemId));
      if (wantAudio) {
        this.options.send(audioContentPartAdded(responseId, itemId, audioIndex));
        if (wantText) this.options.send(textContentPartAdded(responseId, itemId, textIndex));
      } else {
        this.options.send(contentPartAdded(responseId, itemId));
      }

      const req = responsesRequestFrom(this.state, overrides);
      const result = await proxyResponsesViaDialect({
        req,
        provider: this.provider,
        apiKey: this.options.apiKey,
        user: this.options.user,
        signal: controller.signal,
        ...(this.options.deps ? { deps: this.options.deps } : {}),
      });

      if (!result.ok) {
        this.options.send(
          errorEvent(
            "server_error",
            result.error?.code ?? "upstream_error",
            result.error?.message ?? "The upstream request failed",
          ),
        );
        this.options.send(responseDone(responseId, this.state.model, null, "failed"));
        return;
      }

      const usage = await this.pump(result, responseId, itemId, (chunk) => {
        text += chunk;
        if (wantAudio) {
          this.options.send(audioTranscriptDelta(responseId, itemId, chunk, audioIndex));
          if (wantText) {
            this.options.send(responseTextDelta(responseId, itemId, chunk, textIndex));
          }
        } else {
          this.options.send(outputTextDelta(responseId, itemId, chunk));
        }
      });

      if (wantAudio) {
        let audioStatus: "ok" | "failed" = "ok";
        if (text && this.options.audio) {
          const synthesized = await this.options.audio.synthesize({
            text,
            voice: this.state.voice,
            signal: controller.signal,
          });
          if (synthesized.ok) {
            for (const chunk of audioBase64Chunks(synthesized.value)) {
              this.options.send(audioDelta(responseId, itemId, chunk, audioIndex));
            }
          } else if (!this.cancelled) {
            audioStatus = "failed";
            this.options.send(
              errorEvent("server_error", synthesized.error.code, synthesized.error.message),
            );
          }
        }
        this.options.send(audioTranscriptDone(responseId, itemId, text, audioIndex));
        this.options.send(audioDone(responseId, itemId, audioIndex));
        this.options.send(audioContentPartDone(responseId, itemId, text, audioIndex));
        if (wantText) {
          this.options.send(responseTextDone(responseId, itemId, text, textIndex));
          this.options.send(textContentPartDone(responseId, itemId, text, textIndex));
        }
        const content: unknown[] = [{ type: "audio", transcript: text }];
        if (wantText) content.push({ type: "text", text });
        this.options.send(outputItemWithContentDone(responseId, itemId, content));
        const status = this.cancelled ? "cancelled" : audioStatus === "failed" ? "failed" : "completed";
        this.options.send(
          responseDone(responseId, this.state.model, usage, status, [
            {
              id: itemId,
              type: "message",
              status,
              role: "assistant",
              content,
            },
          ]),
        );
        if (audioStatus === "failed") {
          // The response already carries status "failed" in response.done.
        }
      } else {
        this.options.send(outputTextDone(responseId, itemId, text));
        this.options.send(contentPartDone(responseId, itemId, text));
        this.options.send(outputItemDone(responseId, itemId, text));
        this.options.send(
          responseDone(
            responseId,
            this.state.model,
            usage,
            this.cancelled ? "cancelled" : "completed",
          ),
        );
      }

      if (text) this.state.items.push({ id: itemId, role: "assistant", text });
    } catch (err) {
      if (this.cancelled) {
        this.options.send(responseDone(responseId, this.state.model, null, "cancelled"));
        return;
      }
      this.options.send(errorEvent("server_error", "upstream_error", String(err)));
      this.options.send(responseDone(responseId, this.state.model, null, "failed"));
    } finally {
      this.inFlight = null;
    }
  }

  /**
   * Read the pivot's frames and turn them into Realtime events.
   */
  private async pump(
    result: ProxyResult,
    responseId: string,
    itemId: string,
    onText: (chunk: string) => void,
  ): Promise<RealtimeUsage | null> {
    void responseId;
    void itemId;
    if (!result.body) {
      const data = asRecord(result.data);
      const text = typeof data?.output_text === "string" ? data.output_text : "";
      if (text) onText(text);
      return usageFromResponsesEvent({ response: data });
    }

    const reader = result.body.getReader();
    const decoder = new TextDecoder();
    let pending = "";
    let usage: RealtimeUsage | null = null;

    const consume = (line: string): void => {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) return;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === "[DONE]") return;
      let event: unknown;
      try {
        event = JSON.parse(payload);
      } catch {
        return;
      }
      const record = asRecord(event);
      const type = typeof record?.type === "string" ? record.type : "";
      if (type === "response.output_text.delta") {
        const delta = record?.delta;
        if (typeof delta === "string" && delta) onText(delta);
        return;
      }
      if (type === "response.completed") {
        usage = usageFromResponsesEvent(event);
      }
    };

    try {
      for (;;) {
        const result_read = await reader.read();
        if (result_read.done) break;
        pending += decoder.decode(result_read.value, { stream: true });
        let newline = pending.indexOf("\n");
        while (newline !== -1) {
          consume(pending.slice(0, newline));
          pending = pending.slice(newline + 1);
          newline = pending.indexOf("\n");
        }
      }
      pending += decoder.decode();
      if (pending.trim()) consume(pending);
    } finally {
      try {
        await reader.cancel();
      } catch {
        /* the source may already be gone */
      }
    }

    return usage;
  }
}

// Keep the constant referenced for readers of this module.
void REALTIME_SAMPLE_RATE;
