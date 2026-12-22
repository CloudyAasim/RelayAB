"use client";

/**
 * app/(user)/dashboard/models/RealtimeTester.tsx
 *
 * The Realtime test tab. It speaks the WebSocket event protocol the gateway
 * serves at `/v1/realtime`:
 *
 *   本账号      in-process through the same bridge/session, using the account
 *               credential (which has no plaintext key to paste)
 *   服务密钥    the browser opens the public WebSocket itself with a pasted
 *               `sk-relay-…` key, so the real wire path is what gets tested
 *   其他服务商  an arbitrary upstream WebSocket, probed by the server because a
 *               browser cannot set the Authorization header on a WebSocket
 *
 * The model picker only offers models the signed-in account may call; the
 * chosen model can also be saved as the account's default Realtime model.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { EndpointLine } from "@/components/ui/EndpointLine";
import { CredentialChoice, type Mode } from "@/lib/assistant/CredentialPanel";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { CallInspector, type CallRecord } from "./CallInspector";
import { OtherRealtimeProbe } from "./OtherRealtimeProbe";
import {
  buildAudioAppendEvent,
  buildAudioCommitEvent,
  buildResponseCreateEvent,
  buildSessionUpdate,
  buildUserMessageEvent,
  bytesToBase64,
  chunkBase64Pcm,
  parseRealtimeEvent,
  REALTIME_PCM_SAMPLE_RATE,
  realtimeGatewayUrl,
  summarizeRealtimeEvents,
  type RealtimeEvent,
  type RealtimeSummary,
  type RealtimeTurnDetectionInput,
} from "@/lib/realtime/client-protocol";
import {
  decodeAudioFileToPcm16,
  pcm16Base64ToWavBlob,
  playPcm16Base64,
  type DecodedAudio,
  type PlaybackHandle,
} from "@/lib/realtime/browser-audio";

interface Props {
  /** API base to address; defaults to the page's own origin. */
  apiBase?: string;
  /** Chat models this account may call — the only ones selectable here. */
  models: string[];
  /** Initially selected model (user preference or admin default, if allowed). */
  defaultModel: string | null;
  /** The administrator's default Realtime model, for the hint. */
  adminDefaultModel: string | null;
  /** Whether /v1/realtime is enabled on this deployment. */
  realtimeEnabled: boolean;
  embedded?: boolean;
}

type ConfigMode = "account" | "key" | "other";
type SessionMode = "text" | "audio";

interface Turn {
  role: "user" | "assistant";
  content: string;
  transcript?: string;
  audio?: string;
}

interface TurnInput {
  model: string;
  prompt?: string;
  instructions?: string;
  modalities: Array<"text" | "audio">;
  voice?: string;
  inputAudio?: string;
  turnDetection?: RealtimeTurnDetectionInput | null;
}

interface AccountResult {
  events: RealtimeEvent[];
  summary: RealtimeSummary;
  latencyMs: number;
  ttftMs: number | null;
  model: string;
}

export function RealtimeTester({
  apiBase,
  models,
  defaultModel,
  adminDefaultModel,
  realtimeEnabled,
  embedded = false,
}: Props) {
  const t = useT();
  const router = useRouter();
  const [configMode, setConfigMode] = useState<ConfigMode>("account");
  const [relayKey, setRelayKey] = useState("");
  const [model, setModel] = useState(() =>
    defaultModel && models.includes(defaultModel) ? defaultModel : models[0] ?? "",
  );
  const [sessionMode, setSessionMode] = useState<SessionMode>("text");
  const [instructions, setInstructions] = useState("");
  const [prompt, setPrompt] = useState("");
  const [voice, setVoice] = useState("");
  const [vad, setVad] = useState<"off" | "server_vad">("off");
  const [vadThreshold, setVadThreshold] = useState("0.5");
  const [vadPrefix, setVadPrefix] = useState("300");
  const [vadSilence, setVadSilence] = useState("500");
  const [vadCreateResponse, setVadCreateResponse] = useState(true);
  const [vadInterrupt, setVadInterrupt] = useState(false);
  const [audioName, setAudioName] = useState("");
  const [decoded, setDecoded] = useState<DecodedAudio | null>(null);
  const [decoding, setDecoding] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [streamText, setStreamText] = useState("");
  const [streamTranscript, setStreamTranscript] = useState("");
  const [events, setEvents] = useState<RealtimeEvent[]>([]);
  const [summary, setSummary] = useState<RealtimeSummary | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  const [ttft, setTtft] = useState<number | null>(null);
  const [call, setCall] = useState<CallRecord | null>(null);
  const [savedDefault, setSavedDefault] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [savedError, setSavedError] = useState<string | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const socketMetaRef = useRef<{ model: string; key: string } | null>(null);
  const messageHandlerRef = useRef<((event: RealtimeEvent) => void) | null>(null);
  const closeHandlerRef = useRef<((reason?: string) => void) | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  const playbackRef = useRef<PlaybackHandle | null>(null);
  const textRef = useRef("");
  const transcriptRef = useRef("");

  const base = useMemo(
    () => apiBase || (typeof window !== "undefined" ? window.location.origin : ""),
    [apiBase],
  );

  const displayWsUrl = useMemo(
    () => (model ? realtimeGatewayUrl(base, { model }) : ""),
    [base, model],
  );

  const closeSocketNow = useCallback(() => {
    const ws = socketRef.current;
    socketRef.current = null;
    socketMetaRef.current = null;
    messageHandlerRef.current = null;
    closeHandlerRef.current = null;
    if (ws) {
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      cancelRef.current?.();
      closeSocketNow();
      playbackRef.current?.stop();
    };
  }, [closeSocketNow]);

  useEffect(() => {
    closeSocketNow();
  }, [configMode, model, relayKey, closeSocketNow]);

  const openSocket = useCallback((): Promise<WebSocket> => {
    const key = relayKey.trim();
    const existing = socketRef.current;
    if (
      existing &&
      existing.readyState === WebSocket.OPEN &&
      socketMetaRef.current?.model === model &&
      socketMetaRef.current?.key === key
    ) {
      return Promise.resolve(existing);
    }
    closeSocketNow();
    const ws = new WebSocket(realtimeGatewayUrl(base, { model, apiKey: key }));
    socketRef.current = ws;
    socketMetaRef.current = { model, key };
    ws.onmessage = (event) => {
      if (typeof event.data !== "string") return;
      const parsed = parseRealtimeEvent(event.data);
      if (parsed) messageHandlerRef.current?.(parsed);
    };
    ws.onclose = () => {
      if (socketRef.current === ws) {
        socketRef.current = null;
        socketMetaRef.current = null;
      }
      closeHandlerRef.current?.("closed");
    };
    ws.onerror = () => {
      closeHandlerRef.current?.("error");
    };
    return new Promise<WebSocket>((resolve, reject) => {
      ws.addEventListener("open", () => resolve(ws), { once: true });
      ws.addEventListener(
        "error",
        () => reject(new Error("WebSocket connection failed")),
        { once: true },
      );
    });
  }, [base, model, relayKey, closeSocketNow]);

  const turnDetection = useMemo<RealtimeTurnDetectionInput | null>(() => {
    if (sessionMode !== "audio" || vad !== "server_vad") return null;
    const threshold = Number(vadThreshold);
    const prefix = Number(vadPrefix);
    const silence = Number(vadSilence);
    return {
      type: "server_vad",
      ...(Number.isFinite(threshold) ? { threshold: Math.max(0, Math.min(1, threshold)) } : {}),
      ...(Number.isFinite(prefix) ? { prefixPaddingMs: Math.max(0, Math.round(prefix)) } : {}),
      ...(Number.isFinite(silence) ? { silenceDurationMs: Math.max(0, Math.round(silence)) } : {}),
      createResponse: vadCreateResponse,
      interruptResponse: vadInterrupt,
    };
  }, [
    sessionMode,
    vad,
    vadThreshold,
    vadPrefix,
    vadSilence,
    vadCreateResponse,
    vadInterrupt,
  ]);

  function buildInput(): TurnInput {
    return {
      model,
      ...(prompt.trim() ? { prompt: prompt.trim() } : {}),
      ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
      modalities: sessionMode === "audio" ? ["audio", "text"] : ["text"],
      ...(sessionMode === "audio" && voice.trim() ? { voice: voice.trim() } : {}),
      ...(sessionMode === "audio" && decoded ? { inputAudio: decoded.base64 } : {}),
      ...(sessionMode === "audio" ? { turnDetection } : {}),
    };
  }

  function resetRun() {
    setError(null);
    setStreamText("");
    setStreamTranscript("");
    textRef.current = "";
    transcriptRef.current = "";
    setEvents([]);
    setSummary(null);
    setLatency(null);
    setTtft(null);
    setCall(null);
    setBusy(true);
  }

  function applySummary(
    nextSummary: RealtimeSummary,
    nextLatency: number | null,
    nextTtft: number | null,
    nextEvents: RealtimeEvent[],
    userContent: string,
    nextCall: CallRecord | null,
  ) {
    setEvents(nextEvents);
    setSummary(nextSummary);
    setLatency(nextLatency);
    setTtft(nextTtft);
    setCall(nextCall);
    if (nextSummary.error) {
      setError(nextSummary.error.message);
    } else if (nextSummary.status === "failed") {
      setError(t("dashboard.models.realtime.failed"));
    }
    const answer = nextSummary.transcript || nextSummary.outputText;
    setTurns((prev) => [
      ...prev,
      { role: "user", content: userContent },
      ...(answer || nextSummary.audioBase64
        ? [
            {
              role: "assistant" as const,
              content: answer,
              ...(nextSummary.transcript ? { transcript: nextSummary.transcript } : {}),
              ...(nextSummary.audioBase64 ? { audio: nextSummary.audioBase64 } : {}),
            },
          ]
        : []),
    ]);
    if (nextSummary.audioBase64) {
      try {
        playbackRef.current?.stop();
        playbackRef.current = playPcm16Base64(nextSummary.audioBase64);
      } catch {
        /* playback is best-effort */
      }
    }
  }

  function userContentForRun(): string {
    if (sessionMode === "audio" && decoded) {
      return t("dashboard.models.realtime.audioInputLabel", { name: audioName || "audio" });
    }
    return prompt.trim();
  }

  async function runAccountTurn(input: TurnInput, userContent: string, started: number) {
    const controller = new AbortController();
    abortRef.current = controller;
    cancelRef.current = () => controller.abort();
    const callBody = {
      ...input,
      ...(input.inputAudio
        ? { inputAudio: `<base64 pcm16 ${decoded?.bytes ?? 0} bytes>` }
        : {}),
    };
    try {
      const res = await fetch("/api/assistant/test-realtime", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal: controller.signal,
      });
      const json = (await res.json().catch(() => null)) as
        | { ok: boolean; data?: AccountResult; error?: { code?: string; message?: string } }
        | null;
      const elapsed = Date.now() - started;
      if (!json?.ok || !json.data) {
        setCall({
          method: "POST",
          url: "/api/assistant/test-realtime",
          headers: { "Content-Type": "application/json" },
          body: callBody,
          status: res.status,
          latencyMs: elapsed,
          responseBody: json,
        });
        setError(
          apiErrorMessage(
            t,
            json?.error?.code,
            json?.error?.message ?? `HTTP ${res.status}`,
          ),
        );
        return;
      }
      const data = json.data;
      applySummary(
        data.summary,
        data.latencyMs,
        data.ttftMs,
        data.events,
        userContent,
        {
          method: "POST",
          url: "/api/assistant/test-realtime",
          headers: { "Content-Type": "application/json" },
          body: callBody,
          status: res.status,
          latencyMs: data.latencyMs,
          responseBody: json,
        },
      );
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setError(t("common.networkError"));
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      cancelRef.current = null;
      setBusy(false);
    }
  }

  async function runKeyTurn(input: TurnInput, userContent: string, started: number) {
    let ws: WebSocket;
    try {
      ws = await openSocket();
    } catch {
      setError(t("common.networkError"));
      setBusy(false);
      return;
    }
    const displayUrl = realtimeGatewayUrl(base, { model });
    const callBody = {
      ...input,
      ...(input.inputAudio
        ? { inputAudio: `<base64 pcm16 ${decoded?.bytes ?? 0} bytes>` }
        : {}),
    };
    const turnEvents: RealtimeEvent[] = [];
    let responseStarted = false;
    let finished = false;
    let ttftAt: number | null = null;
    let errorGrace: ReturnType<typeof setTimeout> | null = null;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    let resolveTurn: (() => void) | null = null;
    const done = new Promise<void>((resolve) => {
      resolveTurn = resolve;
    });
    const finish = () => {
      if (finished) return;
      finished = true;
      if (errorGrace) clearTimeout(errorGrace);
      if (timeout) clearTimeout(timeout);
      messageHandlerRef.current = null;
      closeHandlerRef.current = null;
      cancelRef.current = null;
      resolveTurn?.();
    };
    cancelRef.current = finish;
    timeout = setTimeout(finish, 120_000);
    messageHandlerRef.current = (event) => {
      if (finished) return;
      turnEvents.push(event);
      setEvents([...turnEvents]);
      const type = event.type ?? "";
      if (type === "response.created") {
        responseStarted = true;
        if (errorGrace) {
          clearTimeout(errorGrace);
          errorGrace = null;
        }
      }
      if (
        ttftAt === null &&
        (type === "response.output_text.delta" ||
          type === "response.audio_transcript.delta" ||
          type === "response.audio.delta")
      ) {
        ttftAt = Date.now();
        setTtft(ttftAt - started);
      }
      if (type === "response.output_text.delta" && typeof event.delta === "string") {
        textRef.current += event.delta;
        setStreamText(textRef.current);
      }
      if (
        type === "response.audio_transcript.delta" &&
        typeof event.delta === "string"
      ) {
        transcriptRef.current += event.delta;
        setStreamTranscript(transcriptRef.current);
      }
      if (type === "response.done") {
        finish();
        return;
      }
      if (type === "error" && !responseStarted && !errorGrace) {
        errorGrace = setTimeout(finish, 300);
      }
    };
    closeHandlerRef.current = () => {
      if (!finished) finish();
    };

    try {
      ws.send(
        JSON.stringify(
          buildSessionUpdate({
            ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
            modalities: input.modalities,
            ...(sessionMode === "audio" && voice.trim() ? { voice: voice.trim() } : {}),
            inputAudioFormat: "pcm16",
            outputAudioFormat: "pcm16",
            ...(sessionMode === "audio" ? { turnDetection } : {}),
          }),
        ),
      );
      if (sessionMode === "audio" && decoded) {
        for (const chunk of chunkBase64Pcm(decoded.base64, 4096)) {
          ws.send(JSON.stringify(buildAudioAppendEvent(chunk)));
        }
        if (turnDetection && turnDetection.type === "server_vad") {
          const silence = new Uint8Array(
            Math.round((REALTIME_PCM_SAMPLE_RATE * 700) / 1000) * 2,
          );
          for (const chunk of chunkBase64Pcm(bytesToBase64(silence), 4096)) {
            ws.send(JSON.stringify(buildAudioAppendEvent(chunk)));
          }
        } else {
          ws.send(JSON.stringify(buildAudioCommitEvent()));
          ws.send(JSON.stringify(buildResponseCreateEvent()));
        }
      } else {
        ws.send(JSON.stringify(buildUserMessageEvent(prompt.trim())));
        ws.send(JSON.stringify(buildResponseCreateEvent()));
      }
    } catch {
      setError(t("common.networkError"));
      finish();
    }

    await done;
    const elapsed = Date.now() - started;
    const nextSummary = summarizeRealtimeEvents(turnEvents);
    const nextTtft = ttftAt !== null ? ttftAt - started : null;
    applySummary(nextSummary, elapsed, nextTtft, turnEvents, userContent, {
      method: "WS",
      url: displayUrl,
      status: 101,
      latencyMs: elapsed,
      body: callBody,
      responseBody: turnEvents,
    });
    if (!nextSummary.hasResponseDone && !nextSummary.error) {
      setError(t("dashboard.models.realtime.timeout"));
    }
    setStreamText("");
    setStreamTranscript("");
    setBusy(false);
  }

  async function send() {
    if (busy) return;
    if (!model) {
      setError(t("dashboard.models.realtime.needsModel"));
      return;
    }
    if (configMode === "key" && !relayKey.trim()) {
      setError(t("dashboard.models.realtime.needsKey"));
      return;
    }
    const hasInput =
      sessionMode === "audio" ? Boolean(decoded) || Boolean(prompt.trim()) : Boolean(prompt.trim());
    if (!hasInput) {
      setError(t("dashboard.models.realtime.promptOrAudio"));
      return;
    }
    const input = buildInput();
    const userContent = userContentForRun();
    resetRun();
    const started = Date.now();
    if (configMode === "key") {
      await runKeyTurn(input, userContent, started);
      return;
    }
    await runAccountTurn(input, userContent, started);
  }

  function stop() {
    abortRef.current?.abort();
    abortRef.current = null;
    cancelRef.current?.();
    cancelRef.current = null;
    closeSocketNow();
    playbackRef.current?.stop();
    playbackRef.current = null;
    setBusy(false);
  }

  function clearAll() {
    stop();
    setTurns([]);
    setEvents([]);
    setSummary(null);
    setLatency(null);
    setTtft(null);
    setCall(null);
    setError(null);
    setStreamText("");
    setStreamTranscript("");
  }

  async function onAudioFile(file: File | null) {
    setAudioError(null);
    setDecoded(null);
    setAudioName(file?.name ?? "");
    if (!file) return;
    setDecoding(true);
    try {
      const out = await decodeAudioFileToPcm16(file);
      setDecoded(out);
    } catch (err) {
      setAudioError(
        t("dashboard.models.realtime.audioDecodeFailed", {
          reason: err instanceof Error ? err.message : String(err),
        }),
      );
    } finally {
      setDecoding(false);
    }
  }

  async function saveDefault() {
    if (!model || savedDefault === "saving") return;
    setSavedDefault("saving");
    setSavedError(null);
    try {
      const res = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ realtimeModel: model }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: { code?: string; message?: string } }
        | null;
      if (json?.ok) {
        setSavedDefault("saved");
        router.refresh();
      } else {
        setSavedDefault("error");
        setSavedError(
          apiErrorMessage(t, json?.error?.code, json?.error?.message ?? `HTTP ${res.status}`),
        );
      }
    } catch {
      setSavedDefault("error");
      setSavedError(t("common.networkError"));
    }
  }

  function downloadAudio(base64: string) {
    const blob = pcm16Base64ToWavBlob(base64);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "realtime-response.wav";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const content = (
    <div className="space-y-4">
      {!realtimeEnabled && (
        <p className="rounded-md border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">
          {t("dashboard.models.realtime.disabled")}
        </p>
      )}

      <CredentialChoice
        mode={configMode === "other" ? "key" : configMode}
        onModeChange={(next) => setConfigMode(next)}
        relayKey={relayKey}
        onRelayKeyChange={setRelayKey}
        modeLabels={{
          account: t("dashboard.models.config.account"),
          key: t("dashboard.models.config.key"),
        }}
        extraOption={{
          label: t("dashboard.models.config.other"),
          selected: configMode === "other",
          onSelect: () => setConfigMode("other"),
        }}
        hideKeyField={configMode === "other"}
        variant="select"
        keyFieldLabel={t("dashboard.models.gateway.keyLabel")}
      />

      {configMode === "other" ? (
        <OtherRealtimeProbe embedded />
      ) : (
        <>
          <EndpointLine
            label={t("dashboard.models.probe.endpoint")}
            method={configMode === "account" ? "POST" : "WS"}
            url={configMode === "account" ? "/api/assistant/test-realtime" : displayWsUrl}
          />

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1">
                <Select
                  label={t("dashboard.models.realtime.model")}
                  value={model}
                  onChange={(e) => {
                    setModel(e.target.value);
                    setSavedDefault("idle");
                    setSavedError(null);
                  }}
                  disabled={models.length === 0}
                  hint={t("dashboard.models.realtime.modelHint", {
                    default:
                      adminDefaultModel ?? t("dashboard.models.realtime.modelHintNone"),
                  })}
                >
                  {models.map((id) => (
                    <option key={id} value={id}>
                      {id}
                    </option>
                  ))}
                </Select>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void saveDefault()}
                disabled={!model || savedDefault === "saving"}
              >
                {t("dashboard.models.realtime.saveDefault")}
              </Button>
            </div>
            {models.length === 0 && (
              <p className="text-xs text-muted-foreground">
                {t("dashboard.models.realtime.noModels")}
              </p>
            )}
            {savedDefault === "saved" && (
              <p className="text-xs text-muted-foreground">
                {t("dashboard.models.realtime.defaultSaved")}
              </p>
            )}
            {savedDefault === "error" && savedError && (
              <p className="text-xs text-destructive">{savedError}</p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label={t("dashboard.models.realtime.mode")}
              value={sessionMode}
              onChange={(e) => setSessionMode(e.target.value as SessionMode)}
            >
              <option value="text">{t("dashboard.models.realtime.modeText")}</option>
              <option value="audio">{t("dashboard.models.realtime.modeAudio")}</option>
            </Select>
          </div>

          <details className="rounded-md border border-border px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium text-foreground">
              {t("dashboard.models.realtime.instructions")}
            </summary>
            <textarea
              rows={3}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={t("dashboard.models.realtime.instructionsPlaceholder")}
              className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
          </details>

          <div className="space-y-1.5">
            <label
              htmlFor="realtime-tester-prompt"
              className="block text-sm font-medium text-foreground"
            >
              {t("dashboard.models.realtime.prompt")}
            </label>
            <textarea
              id="realtime-tester-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={t("dashboard.models.realtime.promptPlaceholder")}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
          </div>

          {sessionMode === "audio" && (
            <div className="space-y-3 rounded-md border border-border p-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="realtime-tester-audio"
                  className="block text-sm font-medium text-foreground"
                >
                  {t("dashboard.models.realtime.audioFile")}
                </label>
                <input
                  id="realtime-tester-audio"
                  type="file"
                  accept="audio/*"
                  onChange={(e) => void onAudioFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-sm text-foreground file:mr-3 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:py-1.5 file:text-sm"
                />
                <p className="text-xs text-muted-foreground">
                  {t("dashboard.models.realtime.audioFileHint")}
                </p>
                {decoding && (
                  <p className="text-xs text-muted-foreground">
                    {t("dashboard.models.realtime.audioDecoding")}
                  </p>
                )}
                {decoded && (
                  <p className="text-xs text-muted-foreground">
                    {t("dashboard.models.realtime.audioReady", {
                      ms: String(decoded.durationMs),
                      kb: (decoded.bytes / 1024).toFixed(1),
                    })}
                  </p>
                )}
                {audioError && <p className="text-xs text-destructive">{audioError}</p>}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label={t("dashboard.models.realtime.voice")}
                  placeholder={t("dashboard.models.realtime.voicePlaceholder")}
                  value={voice}
                  onChange={(e) => setVoice(e.target.value)}
                />
                <Select
                  label={t("dashboard.models.realtime.turnDetection")}
                  value={vad}
                  onChange={(e) => setVad(e.target.value as "off" | "server_vad")}
                >
                  <option value="off">{t("dashboard.models.realtime.vadOff")}</option>
                  <option value="server_vad">{t("dashboard.models.realtime.vadServer")}</option>
                </Select>
              </div>

              {vad === "server_vad" && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <Input
                    label={t("dashboard.models.realtime.vadThreshold")}
                    value={vadThreshold}
                    onChange={(e) => setVadThreshold(e.target.value)}
                  />
                  <Input
                    label={t("dashboard.models.realtime.vadPrefix")}
                    value={vadPrefix}
                    onChange={(e) => setVadPrefix(e.target.value)}
                  />
                  <Input
                    label={t("dashboard.models.realtime.vadSilence")}
                    value={vadSilence}
                    onChange={(e) => setVadSilence(e.target.value)}
                  />
                  <label className="flex items-center gap-2 text-sm text-foreground">
                    <input
                      type="checkbox"
                      checked={vadCreateResponse}
                      onChange={(e) => setVadCreateResponse(e.target.checked)}
                      className="h-4 w-4 rounded border-input text-primary focus:ring-ring"
                    />
                    {t("dashboard.models.realtime.vadCreateResponse")}
                  </label>
                  <label className="flex items-center gap-2 text-sm text-foreground">
                    <input
                      type="checkbox"
                      checked={vadInterrupt}
                      onChange={(e) => setVadInterrupt(e.target.checked)}
                      className="h-4 w-4 rounded border-input text-primary focus:ring-ring"
                    />
                    {t("dashboard.models.realtime.vadInterrupt")}
                  </label>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => void send()} disabled={busy || !model}>
              {t("dashboard.models.realtime.send")}
            </Button>
            {busy && (
              <Button variant="outline" onClick={stop}>
                {t("dashboard.models.realtime.stop")}
              </Button>
            )}
            {(turns.length > 0 || events.length > 0) && !busy && (
              <Button variant="ghost" onClick={clearAll}>
                {t("dashboard.models.realtime.clear")}
              </Button>
            )}
          </div>

          {configMode === "key" && !relayKey.trim() && (
            <p className="text-xs text-muted-foreground">
              {t("dashboard.models.realtime.needsKey")}
            </p>
          )}

          {error && (
            <pre className="overflow-x-auto rounded-md bg-destructive/10 p-3 text-xs text-destructive">
              {error}
            </pre>
          )}

          {(latency !== null || ttft !== null || summary) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {latency !== null && (
                <span>
                  {t("dashboard.models.realtime.latency")} {latency} ms
                </span>
              )}
              {ttft !== null && (
                <span>
                  {t("dashboard.models.realtime.ttft")} {ttft} ms
                </span>
              )}
              {summary?.status && (
                <span>
                  {t("dashboard.models.realtime.status")} {summary.status}
                </span>
              )}
              {summary?.usage && (
                <span>
                  {t("dashboard.models.realtime.usage", {
                    prompt: String(summary.usage.input),
                    completion: String(summary.usage.output),
                    total: String(summary.usage.total),
                  })}
                </span>
              )}
            </div>
          )}

          {summary && (
            <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
              <p className="text-xs font-medium text-muted-foreground">
                {t("dashboard.models.realtime.result")}
              </p>
              {summary.inputTranscript && (
                <div>
                  <p className="mb-1 text-xs font-medium text-muted-foreground">
                    {t("dashboard.models.realtime.inputTranscript")}
                  </p>
                  <p className="whitespace-pre-wrap break-words text-sm">
                    {summary.inputTranscript}
                  </p>
                </div>
              )}
              {summary.transcript && (
                <div>
                  <p className="mb-1 text-xs font-medium text-muted-foreground">
                    {t("dashboard.models.realtime.transcript")}
                  </p>
                  <p className="whitespace-pre-wrap break-words text-sm">{summary.transcript}</p>
                </div>
              )}
              {summary.outputText && summary.outputText !== summary.transcript && (
                <div>
                  <p className="mb-1 text-xs font-medium text-muted-foreground">
                    {t("dashboard.models.realtime.answer")}
                  </p>
                  <p className="whitespace-pre-wrap break-words text-sm">{summary.outputText}</p>
                </div>
              )}
              {summary.audioBase64 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    {t("dashboard.models.realtime.audioOutput")} ·{" "}
                    {(summary.audioBytes / 1024).toFixed(1)} KB
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        playbackRef.current?.stop();
                        playbackRef.current = playPcm16Base64(summary.audioBase64);
                      }}
                    >
                      {t("dashboard.models.realtime.playAudio")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        playbackRef.current?.stop();
                        playbackRef.current = null;
                      }}
                    >
                      {t("dashboard.models.realtime.stopAudio")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => downloadAudio(summary.audioBase64)}
                    >
                      {t("dashboard.models.realtime.downloadAudio")}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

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
                {turn.transcript && turn.transcript !== turn.content && (
                  <p className="mb-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">
                    {turn.transcript}
                  </p>
                )}
                <p className="whitespace-pre-wrap break-words text-sm">{turn.content}</p>
              </div>
            ))}
            {busy && (streamText || streamTranscript) && (
              <div className="rounded-md border border-border bg-muted/30 p-3">
                <p className="mb-1 text-xs font-medium text-muted-foreground">
                  {t("dashboard.models.test.assistant")}
                </p>
                <p className="whitespace-pre-wrap break-words text-sm">
                  {streamTranscript || streamText}
                </p>
              </div>
            )}
            {turns.length === 0 && !busy && (
              <p className="rounded-md border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
                {t("dashboard.models.realtime.emptyTurns")}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">
              {t("dashboard.models.realtime.events")} ·{" "}
              {t("dashboard.models.realtime.eventCount", { n: String(events.length) })}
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

          {call && <CallInspector call={call} />}
        </>
      )}
    </div>
  );

  if (embedded) return content;
  return (
    <Card>
      <CardHeader
        title={t("dashboard.models.realtime.title")}
        description={t("dashboard.models.realtime.desc")}
      />
      {content}
    </Card>
  );
}
