"use client";

/**
 * The AI assistant's Realtime voice conversation panel.
 *
 * Captures raw PCM from the microphone through Web Audio (see the shared
 * realtime audio hooks) and sends each turn to /api/assistant/realtime with
 * the prior conversation, so follow-up questions keep their context. Replies
 * play on one gesture-unlocked AudioContext and can be replayed or downloaded.
 */
import { useEffect, useRef, useState } from "react";
import { AudioLines, ChevronDown, Download, Keyboard, Mic, Play, Square } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { cn } from "@/lib/utils";
import { pcm16Base64ToWavBlob } from "@/lib/realtime/browser-audio";
import {
  useMicrophoneCapture,
  useRealtimePlayback,
} from "@/lib/realtime/use-realtime-audio";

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [showText, setShowText] = useState(false);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const mic = useMicrophoneCapture();
  const playback = useRealtimePlayback();

  useEffect(() => {
    if (showText) textInputRef.current?.focus();
  }, [showText]);

  function micErrorMessage(err: { name: string; message: string }): string {
    if (
      err.name === "NotAllowedError" ||
      err.name === "PermissionDeniedError" ||
      err.name === "SecurityError"
    ) {
      return t("assistant.realtime.micPermission");
    }
    if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
      return t("assistant.realtime.micNotFound");
    }
    return t("assistant.realtime.micDenied", { reason: err.message });
  }

  function historyForTurn(): Array<{ role: "user" | "assistant"; text: string }> {
    const audioPlaceholder = t("assistant.realtime.audioInput");
    return turns
      .map((turn) => ({ role: turn.role, text: (turn.text || turn.transcript || "").trim() }))
      .filter((turn) => turn.text.length > 0 && turn.text !== audioPlaceholder)
      .slice(-20);
  }

  async function send(args: { audio?: string; text?: string }) {
    setBusy(true);
    setError(null);
    const history = historyForTurn();
    try {
      const res = await fetch("/api/assistant/realtime", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...args,
          ...(history.length > 0 ? { history } : {}),
        }),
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
      if (data.audioBase64) playback.play(data.audioBase64);
    } catch {
      setError(t("common.networkError"));
    } finally {
      setBusy(false);
    }
  }

  async function startRecording() {
    if (!configured || busy || mic.recording) return;
    setError(null);
    playback.stop();
    // Unlock playback from the same tap that starts capture.
    playback.ensure();
    const started = await mic.start();
    if (!started.ok) setError(micErrorMessage(started.error));
  }

  function stopRecording() {
    if (!mic.recording) return;
    const out = mic.stop();
    if (!out) return;
    if (!out.ok) {
      setError(t("assistant.realtime.noAudio"));
      return;
    }
    void send({ audio: out.audio.base64 });
  }

  async function sendText() {
    const value = text.trim();
    if (!value || busy) return;
    playback.ensure();
    setText("");
    await send({ text: value });
  }

  function downloadAudio(base64: string) {
    const blob = pcm16Base64ToWavBlob(base64);
    const url = URL.createObjectURL(blob);
    const tagName: string = "a";
    const anchor = document.createElement(tagName) as HTMLAnchorElement;
    anchor.href = url;
    anchor.download = "assistant-realtime.wav";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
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

  const statusText = mic.recording
    ? t("assistant.realtime.recording")
    : busy
      ? t("assistant.realtime.processing")
      : null;

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-4xl flex-1 flex-col">
      {statusText && (
        <div className="flex shrink-0 items-center justify-center gap-2 px-5 py-2 text-center">
          <p className="text-xs text-muted-foreground">{statusText}</p>
          {mic.recording && (
            <span className="font-mono text-xs text-muted-foreground">
              {formatElapsed(mic.elapsed)}
            </span>
          )}
        </div>
      )}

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
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => playback.play(turn.audioBase64!)}
                    className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                  >
                    <Play className="h-3 w-3" aria-hidden />
                    {t("assistant.realtime.play")}
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadAudio(turn.audioBase64!)}
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
                  >
                    <Download className="h-3 w-3" aria-hidden />
                    {t("assistant.realtime.downloadAudio")}
                  </button>
                </div>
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
          <div className="space-y-1.5">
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
            <button
              type="button"
              onClick={() => setShowText(false)}
              aria-label={t("assistant.realtime.textCollapse")}
              title={t("assistant.realtime.textCollapse")}
              className="mx-auto flex items-center gap-1 rounded-full px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ChevronDown className="h-3.5 w-3.5" aria-hidden />
              {t("assistant.realtime.textCollapse")}
            </button>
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
            onClick={mic.recording ? stopRecording : () => void startRecording()}
            disabled={busy}
            aria-label={mic.recording ? t("assistant.realtime.stop") : t("assistant.realtime.start")}
            title={mic.recording ? t("assistant.realtime.stop") : t("assistant.realtime.start")}
            className={cn(
              "flex h-16 w-16 items-center justify-center rounded-full shadow-paper transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              "disabled:cursor-not-allowed disabled:opacity-50",
              mic.recording
                ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                : "bg-primary text-primary-foreground hover:bg-primary/90",
            )}
          >
            {mic.recording ? (
              <Square className="h-5 w-5" fill="currentColor" aria-hidden />
            ) : (
              <Mic className="h-7 w-7" aria-hidden />
            )}
          </button>
          <span className="text-xs text-muted-foreground">
            {mic.recording ? t("assistant.realtime.stop") : t("assistant.realtime.start")}
          </span>
        </div>
      </div>
    </div>
  );
}
