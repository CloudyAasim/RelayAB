"use client";

/**
 * The AI assistant's Realtime voice conversation panel.
 *
 * Records a clip in the browser, converts it to 24 kHz mono PCM16 with the
 * shared browser-audio helper, sends one turn to /api/assistant/realtime and
 * plays the returned audio.
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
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
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        releaseStream();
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
            setError(
              t("assistant.realtime.micDenied", {
                reason: err instanceof Error ? err.message : String(err),
              }),
            );
          }
        })();
      };
      recorder.start();
      setRecording(true);
    } catch (err) {
      releaseStream();
      setError(
        t("assistant.realtime.micDenied", {
          reason: err instanceof Error ? err.message : String(err),
        }),
      );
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

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-foreground">{t("assistant.realtime.title")}</h3>
        <p className="mt-1 text-xs text-muted-foreground">{t("assistant.realtime.desc")}</p>
      </div>

      {!configured ? (
        <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
          <p className="text-xs text-muted-foreground">{t("assistant.realtime.notConfigured")}</p>
          <Button type="button" size="sm" onClick={onOpenSettings}>
            {t("assistant.realtime.openSettings")}
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {recording ? (
              <Button type="button" variant="destructive" onClick={stopRecording} disabled={busy}>
                {t("assistant.realtime.stop")}
              </Button>
            ) : (
              <Button type="button" onClick={() => void startRecording()} loading={busy} disabled={busy}>
                {t("assistant.realtime.start")}
              </Button>
            )}
            <span className="text-xs text-muted-foreground">
              {recording
                ? t("assistant.realtime.recording")
                : busy
                  ? t("assistant.realtime.processing")
                  : ""}
            </span>
          </div>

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
              className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm"
              disabled={busy}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => void sendText()}
              disabled={busy || !text.trim()}
            >
              {t("assistant.realtime.sendText")}
            </Button>
          </div>

          {error && (
            <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">{error}</p>
          )}

          <div className="space-y-2">
            {turns.length === 0 && !busy && (
              <p className="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                {t("assistant.realtime.empty")}
              </p>
            )}
            {turns.map((turn, index) => (
              <div
                key={index}
                className={
                  turn.role === "user"
                    ? "rounded-md border border-border bg-background p-2.5"
                    : "rounded-md border border-border bg-muted/30 p-2.5"
                }
              >
                <p className="mb-1 text-xs font-medium text-muted-foreground">
                  {turn.role === "user" ? t("assistant.realtime.you") : t("assistant.realtime.assistant")}
                </p>
                {turn.transcript && turn.transcript !== turn.text && (
                  <p className="mb-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">
                    {turn.transcript}
                  </p>
                )}
                <p className="whitespace-pre-wrap break-words text-sm">{turn.text}</p>
                {turn.audioBase64 && (
                  <div className="mt-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        stopPlayback();
                        playbackRef.current = playPcm16Base64(turn.audioBase64!);
                      }}
                    >
                      {t("assistant.realtime.play")}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
