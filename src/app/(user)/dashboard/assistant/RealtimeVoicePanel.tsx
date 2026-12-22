"use client";

/**
 * The AI assistant's Realtime voice conversation panel.
 *
 * Captures raw PCM from the microphone through Web Audio (instead of
 * MediaRecorder + decodeAudioData) so mobile Safari and Chrome both produce the
 * 24 kHz mono PCM16 the gateway pipeline expects, sends one turn to
 * /api/assistant/realtime and plays the returned audio.
 */
import { useEffect, useRef, useState } from "react";
import { AudioLines, Keyboard, Mic, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { cn } from "@/lib/utils";
import {
  float32ToPcm16Base64,
  playPcm16Base64On,
  type PlaybackHandle,
} from "@/lib/realtime/browser-audio";

export interface RealtimeVoiceTurn {
  role: "user" | "assistant";
  text: string;
  transcript?: string;
  audioBase64?: string;
}

interface RealtimeReply {
  answer: string;
  transcript: string;
  outputText: string;
  inputTranscript: string;
  audioBase64: string;
  audioBytes: number;
  status: string | null;
  latencyMs: number;
  ttftMs: number | null;
  error?: { code?: string | null; message?: string | null } | null;
}

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function audioContextCtor(): typeof AudioContext | undefined {
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

export function RealtimeVoicePanel({
  configured,
  onOpenSettings,
  turns,
  onTurnsChange,
}: {
  configured: boolean;
  onOpenSettings: () => void;
  turns: RealtimeVoiceTurn[];
  onTurnsChange: (next: RealtimeVoiceTurn[]) => void;
}) {
  const t = useT();
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [showText, setShowText] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const playbackRef = useRef<PlaybackHandle | null>(null);
  const playbackContextRef = useRef<AudioContext | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);

  /** Unlock/reuse one playback context so mobile can play after an awaited fetch. */
  function ensurePlaybackContext(): AudioContext | null {
    const Ctor = audioContextCtor();
    if (!Ctor) return null;
    if (!playbackContextRef.current) playbackContextRef.current = new Ctor();
    const ctx = playbackContextRef.current;
    void ctx.resume?.().catch(() => {});
    return ctx;
  }

  function stopPlayback() {
    playbackRef.current?.stop();
    playbackRef.current = null;
  }

  function playAudio(base64: string) {
    const ctx = ensurePlaybackContext();
    if (!ctx) return;
    stopPlayback();
    playbackRef.current = playPcm16Base64On(ctx, base64);
  }

  function releaseCapture() {
    try {
      processorRef.current?.disconnect();
    } catch {
      /* already disconnected */
    }
    processorRef.current = null;
    try {
      sourceRef.current?.disconnect();
    } catch {
      /* already disconnected */
    }
    sourceRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context && context.state !== "closed") {
      try {
        void context.close();
      } catch {
        /* already closed */
      }
    }
  }

  function micErrorMessage(err: unknown): string {
    const name = err instanceof Error ? err.name : "";
    if (
      name === "NotAllowedError" ||
      name === "PermissionDeniedError" ||
      name === "SecurityError"
    ) {
      return t("assistant.realtime.micPermission");
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return t("assistant.realtime.micNotFound");
    }
    return t("assistant.realtime.micDenied", {
      reason: err instanceof Error ? err.message : String(err),
    });
  }

  useEffect(() => {
    return () => {
      releaseCapture();
      stopPlayback();
      const ctx = playbackContextRef.current;
      playbackContextRef.current = null;
      if (ctx && ctx.state !== "closed") {
        try {
          void ctx.close();
        } catch {
          /* already closed */
        }
      }
    };
  }, []);

  useEffect(() => {
    if (!recording) {
      setElapsed(0);
      return;
    }
    const startedAt = Date.now();
    setElapsed(0);
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [recording]);

  useEffect(() => {
    if (showText) textInputRef.current?.focus();
  }, [showText]);

  async function send(args: { audio?: string; text?: string }) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/assistant/realtime", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(args),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok: boolean; data?: RealtimeReply; error?: { code?: string; message?: string } }
        | null;
      if (!json?.ok || !json.data) {
        setError(
          apiErrorMessage(
            t,
            json?.error?.code,
            json?.error?.message ?? t("assistant.realtime.failed"),
          ),
        );
        return;
      }
      const data = json.data;
      const hasOutput = Boolean(data.answer || data.audioBase64);
      const failed = data.status === "failed" || !hasOutput;
      if (failed) {
        const code = data.error?.code ?? "";
        const detail = data.error?.message?.trim();
        const audioSetupCodes = new Set([
          "unsupported_event",
          "unsupported_modality",
          "unsupported_turn_detection",
          "audio_stt_unavailable",
          "audio_tts_unavailable",
        ]);
        setError(
          code === "no_speech" || code === "input_audio_buffer_empty"
            ? t("assistant.realtime.noTranscript")
            : audioSetupCodes.has(code)
              ? t("assistant.realtime.audioUnavailable")
              : detail
                ? t("assistant.realtime.failedDetail", { reason: detail })
                : args.audio && !data.inputTranscript
                  ? t("assistant.realtime.noTranscript")
                  : t("assistant.realtime.failed"),
        );
        // Nothing was recognised or answered: keep the failed attempt out of
        // the saved history and let the error message stand on its own.
        if (!data.inputTranscript) return;
      }
      const userTurn: RealtimeVoiceTurn = {
        role: "user",
        text: data.inputTranscript || (args.text ?? "").trim() || t("assistant.realtime.audioInput"),
        ...(data.inputTranscript ? { transcript: data.inputTranscript } : {}),
      };
      const nextTurns: RealtimeVoiceTurn[] = [
        ...turns,
        userTurn,
        ...(data.answer || data.audioBase64
          ? [
              {
                role: "assistant" as const,
                text: data.answer,
                ...(data.transcript ? { transcript: data.transcript } : {}),
                ...(data.audioBase64 ? { audioBase64: data.audioBase64 } : {}),
              },
            ]
          : []),
      ];
      onTurnsChange(nextTurns);
      if (data.audioBase64) {
        playAudio(data.audioBase64);
      }
    } catch {
      setError(t("common.networkError"));
    } finally {
      setBusy(false);
    }
  }

  async function startRecording() {
    if (!configured || busy || recording) return;
    setError(null);
    stopPlayback();
    ensurePlaybackContext();
    const AudioCtor = audioContextCtor();
    if (!AudioCtor || !navigator.mediaDevices?.getUserMedia) {
      setError(t("assistant.realtime.micDenied", { reason: "Audio capture unavailable" }));
      return;
    }
    // Create and resume the context synchronously inside the tap: mobile
    // browsers only allow it to start from a user gesture, and waiting for the
    // permission prompt first would lose that gesture.
    let context: AudioContext;
    try {
      context = new AudioCtor();
      void context.resume?.().catch(() => {});
    } catch (err) {
      setError(micErrorMessage(err));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      audioContextRef.current = context;
      // Do not await resume here: iOS can leave the promise pending when it is
      // called outside the original gesture, and the processor must start now.
      void context.resume?.().catch(() => {});
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(4096, 1, 1);
      pcmChunksRef.current = [];
      processor.onaudioprocess = (event) => {
        const input = event.inputBuffer.getChannelData(0);
        pcmChunksRef.current.push(new Float32Array(input));
      };
      source.connect(processor);
      processor.connect(context.destination);
      sourceRef.current = source;
      processorRef.current = processor;
      setRecording(true);
    } catch (err) {
      releaseCapture();
      try {
        void context.close();
      } catch {
        /* already closed */
      }
      setError(micErrorMessage(err));
    }
  }

  function stopRecording() {
    if (!recording) return;
    setRecording(false);
    const chunks = pcmChunksRef.current;
    pcmChunksRef.current = [];
    const sampleRate = audioContextRef.current?.sampleRate ?? 48000;
    releaseCapture();
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    if (total < sampleRate * 0.15) {
      setError(t("assistant.realtime.noAudio"));
      return;
    }
    const samples = new Float32Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      samples.set(chunk, offset);
      offset += chunk.length;
    }
    try {
      const decoded = float32ToPcm16Base64(samples, sampleRate);
      if (!decoded.base64) {
        setError(t("assistant.realtime.noAudio"));
        return;
      }
      void send({ audio: decoded.base64 });
    } catch {
      setError(t("assistant.realtime.failed"));
    }
  }

  async function sendText() {
    const value = text.trim();
    if (!value || busy) return;
    ensurePlaybackContext();
    setText("");
    await send({ text: value });
  }

  if (!configured) {
    return (
      <div className="mx-auto flex h-full w-full max-w-4xl flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="flex h-20 w-20 items-center justify-center rounded-full border border-border bg-muted/40 text-muted-foreground">
          <AudioLines className="h-8 w-8" aria-hidden />
        </div>
        <p className="max-w-xs text-sm text-muted-foreground">
          {t("assistant.realtime.notConfigured")}
        </p>
        <Button type="button" size="sm" onClick={onOpenSettings}>
          {t("assistant.realtime.openSettings")}
        </Button>
      </div>
    );
  }

  const statusText = recording
    ? t("assistant.realtime.recording")
    : busy
      ? t("assistant.realtime.processing")
      : t("assistant.realtime.ready");

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-4xl flex-1 flex-col">
      <div className="flex flex-col items-center gap-3 px-5 pb-4 pt-8 text-center">
        <div className="relative flex h-28 w-28 items-center justify-center">
          {recording && (
            <span className="absolute inset-0 animate-ping rounded-full bg-destructive/20" />
          )}
          {busy && <span className="absolute inset-0 animate-pulse rounded-full bg-primary/15" />}
          <div
            className={cn(
              "relative flex h-20 w-20 items-center justify-center rounded-full border shadow-paper transition-colors",
              recording
                ? "border-destructive/40 bg-destructive/10 text-destructive"
                : "border-primary/30 bg-primary/10 text-primary",
            )}
          >
            <AudioLines className="h-8 w-8" aria-hidden />
          </div>
        </div>

        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">{statusText}</p>
          {recording && (
            <p className="font-mono text-xs text-muted-foreground">{formatElapsed(elapsed)}</p>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto border-t border-border px-4 py-3">
        {turns.length === 0 && !busy && (
          <p className="py-6 text-center text-xs text-muted-foreground">
            {t("assistant.realtime.empty")}
          </p>
        )}
        {turns.map((turn, index) => (
          <div
            key={index}
            className={cn("flex", turn.role === "user" ? "justify-end" : "justify-start")}
          >
            <div
              className={cn(
                "max-w-[85%] space-y-1 rounded-lg px-3 py-2",
                turn.role === "user"
                  ? "rounded-br-sm bg-primary/10 text-foreground"
                  : "rounded-bl-sm border border-border bg-muted/30 text-foreground",
              )}
            >
              {turn.transcript && turn.transcript !== turn.text && (
                <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">
                  {turn.transcript}
                </p>
              )}
              <p className="whitespace-pre-wrap break-words text-sm">{turn.text}</p>
              {turn.audioBase64 && (
                <button
                  type="button"
                  onClick={() => {
                    playAudio(turn.audioBase64!);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  <Play className="h-3 w-3" aria-hidden />
                  {t("assistant.realtime.play")}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-3 border-t border-border p-3 pb-5">
        {error && (
          <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">{error}</p>
        )}

        {showText ? (
          <div className="flex items-center gap-2">
            <input
              ref={textInputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void sendText();
                }
              }}
              placeholder={t("assistant.realtime.textPlaceholder")}
              className="h-10 min-w-0 flex-1 rounded-full border border-input bg-background px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              disabled={busy}
            />
            <Button
              type="button"
              variant="outline"
              className="h-10 rounded-full px-4"
              onClick={() => void sendText()}
              disabled={busy || !text.trim()}
            >
              {t("assistant.realtime.sendText")}
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowText(true)}
            className="mx-auto flex items-center gap-1.5 rounded-full px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Keyboard className="h-3.5 w-3.5" aria-hidden />
            {t("assistant.realtime.textToggle")}
          </button>
        )}

        <div className="flex flex-col items-center gap-1.5 pt-1">
          <button
            type="button"
            onClick={recording ? stopRecording : () => void startRecording()}
            disabled={busy}
            aria-label={recording ? t("assistant.realtime.stop") : t("assistant.realtime.start")}
            title={recording ? t("assistant.realtime.stop") : t("assistant.realtime.start")}
            className={cn(
              "flex h-16 w-16 items-center justify-center rounded-full shadow-paper transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              "disabled:cursor-not-allowed disabled:opacity-50",
              recording
                ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                : "bg-primary text-primary-foreground hover:bg-primary/90",
            )}
          >
            {recording ? (
              <Square className="h-5 w-5" fill="currentColor" aria-hidden />
            ) : (
              <Mic className="h-7 w-7" aria-hidden />
            )}
          </button>
          <span className="text-xs text-muted-foreground">
            {recording ? t("assistant.realtime.stop") : t("assistant.realtime.start")}
          </span>
        </div>
      </div>
    </div>
  );
}
