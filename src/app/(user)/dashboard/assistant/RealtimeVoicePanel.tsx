"use client";

/**
 * The AI assistant's Realtime voice conversation panel.
 *
 * Records a clip in the browser, converts it to 24 kHz mono PCM16 with the
 * shared browser-audio helper, sends one turn to /api/assistant/realtime and
 * plays the returned audio.
 */
import { useEffect, useRef, useState } from "react";
import { AudioLines, Mic, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { cn } from "@/lib/utils";
import {
  decodeAudioFileToPcm16,
  playPcm16Base64,
  type PlaybackHandle,
} from "@/lib/realtime/browser-audio";

interface VoiceTurn {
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
}

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function preferredRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return undefined;
  }
  return [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ].find((type) => MediaRecorder.isTypeSupported(type));
}

export function RealtimeVoicePanel({
  configured,
  onOpenSettings,
}: {
  configured: boolean;
  onOpenSettings: () => void;
}) {
  const t = useT();
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const [text, setText] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const playbackRef = useRef<PlaybackHandle | null>(null);

  function stopPlayback() {
    playbackRef.current?.stop();
    playbackRef.current = null;
  }

  function releaseStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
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
      try {
        recorderRef.current?.stop();
      } catch {
        /* already stopped */
      }
      releaseStream();
      stopPlayback();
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
      if (data.status === "failed" || (!data.answer && !data.audioBase64)) {
        setError(t("assistant.realtime.failed"));
      }
      setTurns((prev) => [
        ...prev,
        {
          role: "user",
          text: data.inputTranscript || (args.text ?? "").trim() || t("assistant.realtime.audioInput"),
          ...(data.inputTranscript ? { transcript: data.inputTranscript } : {}),
        },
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
      ]);
      if (data.audioBase64) {
        stopPlayback();
        playbackRef.current = playPcm16Base64(data.audioBase64);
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
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        setError(t("assistant.realtime.micDenied", { reason: "MediaRecorder unavailable" }));
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = preferredRecorderMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        releaseStream();
        setRecording(false);
        setError(t("assistant.realtime.failed"));
      };
      recorder.onstop = () => {
        releaseStream();
        setRecording(false);
        const chunks = chunksRef.current;
        chunksRef.current = [];
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        if (blob.size === 0) {
          setError(t("assistant.realtime.noAudio"));
          return;
        }
        void (async () => {
          try {
            const decoded = await decodeAudioFileToPcm16(blob);
            if (!decoded.base64) {
              setError(t("assistant.realtime.noAudio"));
              return;
            }
            await send({ audio: decoded.base64 });
          } catch (err) {
            setError(micErrorMessage(err));
          }
        })();
      };
      recorder.start();
      setRecording(true);
    } catch (err) {
      releaseStream();
      setError(micErrorMessage(err));
    }
  }

  function stopRecording() {
    if (!recording) return;
    setRecording(false);
    try {
      recorderRef.current?.stop();
    } catch {
      releaseStream();
    }
  }

  async function sendText() {
    const value = text.trim();
    if (!value || busy) return;
    setText("");
    await send({ text: value });
  }

  if (!configured) {
    return (
      <div className="flex h-full flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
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
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <div className="flex flex-col items-center gap-3 px-5 pb-4 pt-9 text-center">
        <div className="relative flex h-32 w-32 items-center justify-center">
          {recording && (
            <span className="absolute inset-0 animate-ping rounded-full bg-destructive/20" />
          )}
          {busy && <span className="absolute inset-0 animate-pulse rounded-full bg-primary/15" />}
          <div
            className={cn(
              "relative flex h-24 w-24 items-center justify-center rounded-full border shadow-paper transition-colors",
              recording
                ? "border-destructive/40 bg-destructive/10 text-destructive"
                : "border-primary/30 bg-primary/10 text-primary",
            )}
          >
            <AudioLines className="h-9 w-9" aria-hidden />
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
                    stopPlayback();
                    playbackRef.current = playPcm16Base64(turn.audioBase64!);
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
        <div className="flex items-center gap-2">
          <input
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
