"use client";

/**
 * Direct upstream Realtime probe: connect to a vendor's WebSocket from the
 * server (browsers cannot set Authorization on a WebSocket), run one turn and
 * show the events that came back. The key is used for this request only.
 *
 * In addition to typed text it supports a live microphone conversation: each
 * spoken turn is sent with the prior conversation so a stateless probe keeps
 * context across turns.
 */
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { EndpointLine } from "@/components/ui/EndpointLine";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { CallInspector, type CallRecord } from "./CallInspector";
import { Mic, Square } from "lucide-react";
import {
  summarizeRealtimeEvents,
  type RealtimeEvent,
} from "@/lib/realtime/client-protocol";
import {
  useMicrophoneCapture,
  useRealtimePlayback,
} from "@/lib/realtime/use-realtime-audio";

interface ProbeData {
  events: RealtimeEvent[];
  summary: ReturnType<typeof summarizeRealtimeEvents>;
  latencyMs: number;
  ttftMs: number | null;
  model: string;
}

interface ProbeTurn {
  role: "user" | "assistant";
  content: string;
  audio?: string;
  inputAudio?: boolean;
  transcript?: string;
}

export function OtherRealtimeProbe({ embedded = false }: { embedded?: boolean }) {
  const t = useT();
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [voice, setVoice] = useState("");
  const [prompt, setPrompt] = useState("");
  const [instructions, setInstructions] = useState("");
  const [headersJson, setHeadersJson] = useState("");
  const [headersError, setHeadersError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [data, setData] = useState<ProbeData | null>(null);
  const [turns, setTurns] = useState<ProbeTurn[]>([]);
  const [call, setCall] = useState<CallRecord | null>(null);
  const {
    recording: micRecording,
    elapsed: micElapsed,
    start: startMicCapture,
    stop: stopMicCapture,
  } = useMicrophoneCapture();
  const { ensure: ensurePlayback, play: playAudio } = useRealtimePlayback();

  const canRun = Boolean(baseUrl.trim() && model.trim() && prompt.trim() && !busy);

  function historyForTurn(): Array<{ role: "user" | "assistant"; text: string }> {
    return turns
      .map((turn) => ({
        role: turn.role,
        text:
          turn.role === "user" && turn.inputAudio
            ? (turn.transcript ?? "").trim()
            : (turn.content || turn.transcript || "").trim(),
      }))
      .filter((turn) => turn.text.length > 0)
      .slice(-20);
  }

  function micErrorMessage(err: { name: string; message: string }): string {
    if (
      err.name === "NotAllowedError" ||
      err.name === "PermissionDeniedError" ||
      err.name === "SecurityError"
    ) {
      return t("dashboard.models.realtime.micPermission");
    }
    if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
      return t("dashboard.models.realtime.micNotFound");
    }
    return t("dashboard.models.realtime.micDenied", { reason: err.message });
  }

  async function startMic() {
    if (busy || micRecording || !baseUrl.trim() || !model.trim()) return;
    setMicError(null);
    setError(null);
    ensurePlayback();
    const started = await startMicCapture();
    if (!started.ok) setMicError(micErrorMessage(started.error));
  }

  function stopMic() {
    if (!micRecording) return;
    const out = stopMicCapture();
    if (!out) return;
    if (!out.ok) {
      setMicError(t("dashboard.models.realtime.noAudio"));
      return;
    }
    void run({
      audioBase64: out.audio.base64,
      userContent: t("dashboard.models.realtime.voiceInput"),
    });
  }

  async function run(opts?: { audioBase64?: string; userContent?: string }) {
    if (busy) return;
    if (!baseUrl.trim() || !model.trim()) return;
    const audio = opts?.audioBase64;
    const text = prompt.trim();
    if (!audio && !text) return;
    let headers: Record<string, string> | undefined;
    if (headersJson.trim()) {
      try {
        const parsed = JSON.parse(headersJson) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("not-object");
        }
        const out: Record<string, string> = {};
        for (const [name, value] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof value !== "string") throw new Error("not-string");
          out[name] = value;
        }
        headers = out;
      } catch {
        setHeadersError(t("dashboard.models.realtimeOther.headersInvalid"));
        return;
      }
    }
    setHeadersError(null);
    setBusy(true);
    setError(null);
    setData(null);
    setCall(null);
    ensurePlayback();
    const started = Date.now();
    const history = historyForTurn();
    const common = {
      url: baseUrl.trim(),
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      ...(headers ? { headers } : {}),
      model: model.trim(),
      ...(audio ? { inputAudio: audio } : { prompt: text }),
      ...(voice.trim() ? { voice: voice.trim() } : {}),
      ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
      modalities: audio ? (["audio", "text"] as Array<"audio" | "text">) : (["text"] as Array<"audio" | "text">),
      ...(history.length > 0 ? { history } : {}),
    };
    const callBody = {
      ...common,
      ...(audio ? { inputAudio: `<base64 pcm16 ${Math.floor(audio.length * 0.75)} bytes>` } : {}),
    };
    const callHeaders = {
      "Content-Type": "application/json",
      ...(apiKey.trim() ? { Authorization: `Bearer ${apiKey.trim()}` } : {}),
    };
    try {
      const res = await fetch("/api/models/probe-realtime", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(common),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok: boolean; data?: ProbeData; error?: { code?: string; message?: string } }
        | null;
      const elapsed = Date.now() - started;
      setCall({
        method: "POST",
        url: "/api/models/probe-realtime",
        headers: callHeaders,
        body: callBody,
        status: res.status,
        latencyMs: json?.data?.latencyMs ?? elapsed,
        responseBody: json?.data ?? json,
      });
      if (!json?.ok || !json.data) {
        setError(apiErrorMessage(t, json?.error?.code, json?.error?.message ?? t("dashboard.models.realtimeOther.failed")));
        return;
      }
      setData(json.data);
      const s = json.data.summary;
      if (s.error) setError(s.error.message);
      const answer = s.transcript || s.outputText;
      const userText = s.inputTranscript?.trim() || opts?.userContent || text;
      setTurns((prev) => [
        ...prev,
        {
          role: "user",
          content: userText,
          ...(audio ? { inputAudio: true } : {}),
          ...(s.inputTranscript ? { transcript: s.inputTranscript } : {}),
        },
        ...(answer || s.audioBase64
          ? [
              {
                role: "assistant" as const,
                content: answer,
                ...(s.transcript ? { transcript: s.transcript } : {}),
                ...(s.audioBase64 ? { audio: s.audioBase64 } : {}),
              },
            ]
          : []),
      ]);
      if (s.audioBase64) playAudio(s.audioBase64);
    } catch {
      setError(t("common.networkError"));
    } finally {
      setBusy(false);
    }
  }

  const content = (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">{t("dashboard.models.realtimeOther.hint")}</p>
      <EndpointLine
        label={t("dashboard.models.probe.endpoint")}
        method="POST"
        url="/api/models/probe-realtime"
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label={t("dashboard.models.realtimeOther.baseUrl")}
          placeholder="wss://api.openai.com/v1/realtime"
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
        />
        <Input
          label={t("dashboard.models.realtimeOther.apiKey")}
          placeholder="sk-..."
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          autoComplete="off"
        />
        <Input
          label={t("dashboard.models.realtimeOther.model")}
          placeholder="gpt-4o-realtime-preview"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          autoComplete="off"
        />
        <Input
          label={t("dashboard.models.realtime.voice")}
          placeholder={t("dashboard.models.realtime.voicePlaceholder")}
          value={voice}
          onChange={(e) => setVoice(e.target.value)}
          autoComplete="off"
        />
        <Input
          label={t("dashboard.models.realtimeOther.instructions")}
          placeholder="You are a helpful assistant."
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
        />
      </div>
      <div className="space-y-2 rounded-md border border-border bg-muted/20 p-2.5">
        <p className="text-xs font-medium text-muted-foreground">
          {t("dashboard.models.realtime.voiceConversation")}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={micRecording ? "destructive" : "default"}
            onClick={micRecording ? stopMic : () => void startMic()}
            disabled={busy || !baseUrl.trim() || !model.trim()}
          >
            {micRecording ? (
              <Square className="mr-1.5 h-4 w-4" fill="currentColor" aria-hidden />
            ) : (
              <Mic className="mr-1.5 h-4 w-4" aria-hidden />
            )}
            {micRecording
              ? t("dashboard.models.realtime.micStop")
              : t("dashboard.models.realtime.micStart")}
          </Button>
          {micRecording && (
            <span className="font-mono text-xs text-muted-foreground">
              {String(Math.floor(micElapsed / 60)).padStart(2, "0")}:
              {String(micElapsed % 60).padStart(2, "0")}
            </span>
          )}
        </div>
        {micError && <p className="text-xs text-destructive">{micError}</p>}
      </div>
      <div className="space-y-1.5">
        <label htmlFor="other-realtime-prompt" className="block text-sm font-medium text-foreground">
          {t("dashboard.models.realtimeOther.prompt")}
        </label>
        <textarea
          id="other-realtime-prompt"
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Say PONG"
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        />
      </div>
      <details className="rounded-md border border-border px-3 py-2">
        <summary className="cursor-pointer text-sm font-medium text-foreground">
          {t("dashboard.models.realtimeOther.headers")}
        </summary>
        <textarea
          rows={3}
          value={headersJson}
          onChange={(e) => {
            setHeadersJson(e.target.value);
            setHeadersError(null);
          }}
          spellCheck={false}
          placeholder={'{"OpenAI-Beta":"realtime=v1"}'}
          className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs"
        />
        {headersError && <p className="mt-1 text-xs text-destructive">{headersError}</p>}
      </details>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void run()} disabled={!canRun}>
          {busy ? t("dashboard.models.realtimeOther.running") : t("dashboard.models.realtimeOther.run")}
        </Button>
      </div>
      {error && (
        <pre className="overflow-x-auto rounded-md bg-destructive/10 p-3 text-xs text-destructive">
          {error}
        </pre>
      )}
      {turns.length > 0 && (
        <div className="space-y-2">
          {turns.map((turn, index) => (
            <div
              key={index}
              className={
                turn.role === "user"
                  ? "rounded-md border border-border bg-background p-3"
                  : "rounded-md border border-border bg-muted/30 p-3"
              }
            >
              <p className="mb-1 text-xs font-medium text-muted-foreground">
                {turn.role === "user"
                  ? t("dashboard.models.test.you")
                  : t("dashboard.models.test.assistant")}
              </p>
              <p className="whitespace-pre-wrap break-words text-sm">{turn.content}</p>
              {turn.audio && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={() => playAudio(turn.audio!)}
                >
                  {t("dashboard.models.realtime.playAudio")}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      {data && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span>
              {t("dashboard.models.realtime.latency")} {data.latencyMs} ms
            </span>
            {data.ttftMs !== null && (
              <span>
                {t("dashboard.models.realtime.ttft")} {data.ttftMs} ms
              </span>
            )}
            {data.summary.status && (
              <span>
                {t("dashboard.models.realtime.status")} {data.summary.status}
              </span>
            )}
          </div>
          <EventList events={data.events} />
        </div>
      )}
      {call && <CallInspector call={call} />}
    </div>
  );

  if (embedded) return content;
  return <div className="space-y-4">{content}</div>;
}

function EventList({ events }: { events: RealtimeEvent[] }) {
  const t = useT();
  const count = useMemo(() => events.length, [events]);
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">
        {t("dashboard.models.realtime.events")} · {t("dashboard.models.realtime.eventCount", { n: String(count) })}
      </p>
      {events.length === 0 ? (
        <p className="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
          {t("dashboard.models.realtime.empty")}
        </p>
      ) : (
        <div className="max-h-72 space-y-1 overflow-auto rounded-md border border-border p-2">
          {events.map((event, index) => (
            <details key={index} className="rounded border border-border/60 px-2 py-1">
              <summary className="cursor-pointer text-xs font-medium text-foreground">
                {typeof event.type === "string" ? event.type : "event"}
              </summary>
              <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-all text-xs text-muted-foreground">
                {JSON.stringify(event, null, 2)}
              </pre>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
