"use client";

/**
 * src/app/(user)/dashboard/models/MediaTester.tsx
 *
 * Exercise the media models this deployment serves, with the caller's own
 * gateway key, over the same routes a client would use.
 *
 * The four capabilities are genuinely different requests, so they get four
 * forms rather than one generic one:
 *
 *   image.generate   POST /v1/images/generations   JSON, returns urls or b64
 *   video.generate   POST /v1/videos/generations   JSON, returns a task id
 *   audio.tts        POST /v1/audio/speech         JSON, returns audio bytes
 *   audio.stt        POST /v1/audio/transcriptions multipart, returns text
 *
 * A model that is disabled upstream, or missing a spec, is still selectable
 * here: the point of the page is to find out what happens, so a 404 with a
 * readable reason beats a model that silently does not appear.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { Progress } from "@/components/ui/Progress";
import { Download } from "lucide-react";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { CredentialChoice, type Mode } from "@/lib/assistant/CredentialPanel";
import { OtherMediaProbe, type OtherMediaLabels } from "./OtherMediaProbe";
import { EndpointLine } from "@/components/ui/EndpointLine";
import type { RawRequestLabels } from "./RawRequestPanel";
import { readMediaTestResult } from "@/lib/media/test-result";
import { CallInspector, type CallRecord } from "./CallInspector";
import { downloadFileName, saveArtifact } from "@/lib/media/download";

export interface MediaModelOption {
  id: string;
  capability: string;
  provider: string;
}

/**
 * One voice from the deployment's catalogue.
 *
 * The same entry `/v1/audio/voices` returns and the assistant's `list_voices`
 * tool reports — `models: null` means **not narrowed** (the voice applies to
 * every model its provider serves), and `[]` means the voice works with no
 * model at all. The two are different answers, so the picker keeps them apart.
 */
export interface VoiceOption {
  id: string;
  name: string | null;
  provider: string;
  models: string[] | null;
}

interface Labels {
  title: string;
  desc?: string;
  /** What the credential options are called on this page. */
  configAccount: string;
  configKey: string;
  /** The third choice: another vendor, tested directly. */
  configOther: string;
  /** Label above the resolved request URL. */
  endpointLabel: string;
  otherLabels: OtherMediaLabels;
  rawLabels: RawRequestLabels;
  keyLabel: string;
  keyHint: string;
  keyPlaceholder: string;
  model: string;
  prompt: string;
  promptPlaceholder: string;
  size: string;
  duration: string;
  durationHint: string;
  ratio: string;
  voice: string;
  voiceHint: string;
  voiceCustom: string;
  voiceLoading: string;
  voiceEmpty: string;
  voiceListHint: string;
  voiceUnavailable: string;
  voiceFailed: string;
  /** Speech rate multiplier. */
  speed: string;
  speedHint: string;
  language: string;
  audioFile: string;
  run: string;
  running: string;
  /** What this kind of run usually costs in time. */
  progressHint: string;
  needsKey: string;
  needsPrompt: string;
  needsFile: string;
  imageResult: string;
  audioResult: string;
  videoResult: string;
  textResult: string;
  /** The label on the control that saves an artefact to disk. */
  download: string;
  failed: string;
  empty: string;
  unsupported: string;
}

interface Props {
  /** API base to address; defaults to the page's own origin. */
  apiBase?: string;
  models: MediaModelOption[];
  labels: Labels;
}

type Outcome =
  | { kind: "image"; urls: string[]; images: string[]; ms: number }
  | { kind: "audio"; url: string; contentType: string; ms: number }
  | { kind: "music"; payload: unknown; urls: string[]; ms: number }
  | { kind: "video"; payload: unknown; urls: string[]; ms: number }
  | { kind: "text"; text: string; ms: number }
  | { kind: "error"; status: number; body: string; ms: number };

const CAP_LABEL: Record<string, string> = {
  "image.generate": "image.generate",
  "video.generate": "video.generate",
  "audio.tts": "audio.tts",
  "audio.stt": "audio.stt",
  "music.generate": "music.generate",
};

/**
 * MiniMax's `t2a_v2` rejects a request with no `voice_setting.voice_id`, so the
 * field is optional in the spec (`$ifPresent`) and the failure only shows up as
 * an upstream 400 phrased as `missing required parameter`. Pre-filling a voice
 * that is known to work turns that into the default path instead of a trap.
 *
 * **It is the fallback, not the answer.** The picker offers the voices this
 * deployment actually has; this value is what the form falls back to when
 * there is no list to pick from (no vendor answers, or the catalogue could not
 * be read at all).
 */
const MEDIA_PATHS: Record<string, string> = {
  "image.generate": "/v1/images/generations",
  "video.generate": "/v1/videos/generations",
  "audio.tts": "/v1/audio/speech",
  "audio.stt": "/v1/audio/transcriptions",
  "music.generate": "/v1/audio/music",
};

const DEFAULT_TTS_VOICE = "female-shaonv";

/** The picker's "type one in yourself" option. */
const CUSTOM_VOICE = "__custom_voice__";

/**
 * The voices that work with the selected model.
 *
 * `models: null` means **not narrowed** — the voice applies to every model its
 * provider serves, which is the answer a vendor that does not narrow gives.
 * `[]` means the voice works with no model at all, and is a different claim
 * that must not be shown as if it applied.
 *
 * Exported because it is the one piece of the picker with a decision in it,
 * and a decision is worth a test that does not need a browser.
 */
export function applicableVoices(voices: VoiceOption[], model: string): VoiceOption[] {
  return voices.filter((v) => v.models === null || v.models.includes(model));
}

/**
 * Video defaults the form must supply.
 *
 * `minimax-hailuo-02` (V1) accepts only 6s and 10s; `minimax-h3` (V2) needs
 * `duration` *and* an explicit `ratio` — it rejects an omitted or "adaptive"
 * one. A duration in both models' accepted set keeps the default usable
 * whichever spec answers.
 */
const DEFAULT_VIDEO_DURATION = 6;
const VIDEO_RATIOS = ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"] as const;
const DEFAULT_VIDEO_RATIO = "16:9";

/**
 * The control that keeps an artefact.
 *
 * A test page whose output cannot be taken away is a preview, not a tool — and
 * for a video the frame on screen is not the thing that was generated. The save
 * itself is `saveArtifact`'s job; this is only the button.
 *
 * It is a `<button>` rather than an `<a download>` on purpose: the vendors serve
 * artefacts from their own CDNs, where `download` is ignored, so the anchor
 * would silently open a tab. `saveArtifact` tries the bytes first and falls back
 * to that tab only when the CDN forbids reading them.
 */
function ArtifactDownload({ src, filename, label }: { src: string; filename: string; label: string }) {
  return (
    <button
      type="button"
      onClick={() => saveArtifact(src, filename)}
      className={`${buttonVariants({ variant: "outline", size: "sm" })} gap-1.5`}
    >
      <Download className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}

export function MediaTester({
  apiBase,
  models,
  labels,
  embedded = false,
}: Props & { embedded?: boolean }) {
  const [relayKey, setRelayKey] = useState("");
  const [model, setModel] = useState(models[0]?.id ?? "");
  const [prompt, setPrompt] = useState("");
  const [size, setSize] = useState("1024x1024");
  const [voice, setVoice] = useState(DEFAULT_TTS_VOICE);
  const [speed, setSpeed] = useState("");
  const [duration, setDuration] = useState(String(DEFAULT_VIDEO_DURATION));
  const [ratio, setRatio] = useState<string>(DEFAULT_VIDEO_RATIO);
  const [language, setLanguage] = useState("");
  const [configMode, setConfigMode] = useState<"account" | "key" | "other">("account");
  const credentialMode: Mode = configMode === "other" ? "key" : configMode;
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [extraJson, setExtraJson] = useState("");
  const [extraError, setExtraError] = useState<string | null>(null);
  const [call, setCall] = useState<CallRecord | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  /**
   * How long the current run has been going.
   *
   * The upstream gives no percentage for a video job, so the only honest
   * number is the wait itself — and a wait the reader can see is a wait they
   * do not read as a hang. Ticks once a second, and only while busy.
   */
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!busy) {
      setElapsed(0);
      return;
    }
    const started = Date.now();
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(id);
  }, [busy]);

  /**
   * The elapsed time, in the reader's language.
   *
   * The number is only known here, in the browser, so the sentence is built
   * here too — a placeholder has to be filled by `t()`, not by string surgery
   * in a component.
   */
  const t = useT();
  const elapsedLabel = t("dashboard.models.media.elapsed", { n: String(elapsed) });

  /**
   * The voice catalogue, fetched when a text-to-speech model is selected.
   *
   * **Not with the page.** `discoverMedia` runs on the caller's signal and has
   * no deadline of its own, so a vendor that stops answering would hold the
   * models page open for everybody who visits it — and most visitors are not
   * testing speech. Fetched on demand, the same stall only reaches the person
   * who asked for voices.
   *
   * The list is the one `/v1/audio/voices` returns and the assistant's
   * `list_voices` reports, so the picker, the API and the assistant cannot
   * list different voices.
   */
  const [voices, setVoices] = useState<VoiceOption[] | null>(null);
  const [voicesLoading, setVoicesLoading] = useState(false);
  const [voicesError, setVoicesError] = useState<string | null>(null);
  /** Providers whose listing could not be read — a short list is not "all of them". */
  const [voicesUnavailable, setVoicesUnavailable] = useState<string[]>([]);
  /** Whether the person typed a voice instead of picking one. */
  const [voiceCustom, setVoiceCustom] = useState(false);
  /**
   * Whether a request is already on its way.
   *
   * A ref rather than state, because the effect that starts the request
   * depends on the state that starts it — a boolean in state would re-run the
   * effect, whose cleanup would cancel the request it had just started.
   */
  const voiceRequested = useRef(false);

  const current = useMemo(() => models.find((m) => m.id === model), [models, model]);
  const capability = current?.capability ?? "";

  useEffect(() => {
    if (capability !== "audio.tts") {
      /**
       * Leaving speech synthesis.
       *
       * The request that was in flight is about to be cancelled (the cleanup
       * below marks it), so the gate is opened again — otherwise coming back
       * to a speech model would find the gate shut, never ask, and leave the
       * picker permanently empty. The catalogue is worth asking for again
       * anyway: a voice cloned in the meantime should be in it.
       */
      voiceRequested.current = false;
      return;
    }
    if (voices !== null || voicesError !== null || voiceRequested.current) return;

    voiceRequested.current = true;
    let cancelled = false;
    setVoicesLoading(true);

    (async () => {
      try {
        const res = await fetch("/api/assistant/voices");
        const json = (await res.json().catch(() => null)) as
          | {
              ok: boolean;
              data?: {
                voices?: VoiceOption[];
                unavailable?: Array<{ provider: string; reason: string }>;
              };
              error?: { code?: string; message?: string };
            }
          | null;
        if (cancelled) return;
        if (!json?.ok) {
          setVoicesError(apiErrorMessage(t, json?.error?.code, json?.error?.message ?? t("common.failed")));
          return;
        }
        setVoices(json.data?.voices ?? []);
        setVoicesUnavailable((json.data?.unavailable ?? []).map((u) => u.provider));
      } catch {
        if (!cancelled) setVoicesError(t("common.networkError"));
      } finally {
        if (!cancelled) setVoicesLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [capability, voices, voicesError, t]);

  /**
   * The voices that work with the selected model.
   *
   * `models: null` means **not narrowed** — the voice applies to every model
   * its provider serves. `[]` means the voice works with no model at all, which
   * is a different answer and is not offered.
   */
  const applicableVoiceList = useMemo(
    () => applicableVoices(voices ?? [], model),
    [voices, model],
  );

  /**
   * Keep the selected voice applicable to the selected model.
   *
   * Switching from one text-to-speech model to another can leave a voice the
   * new model does not have. Rather than sending it and reading the vendor's
   * 400, the first applicable voice is chosen — unless the person picked a
   * custom one, which is a decision and not an oversight.
   */
  useEffect(() => {
    if (capability !== "audio.tts") return;
    if (!voices || voiceCustom) return;
    if (applicableVoiceList.length === 0) return;
    if (applicableVoiceList.some((v) => v.id === voice)) return;
    setVoice(applicableVoiceList[0].id);
  }, [capability, voices, voiceCustom, applicableVoiceList, voice]);

  const base = apiBase || (typeof window !== "undefined" ? window.location.origin : "");
  const auth = { "Content-Type": "application/json", Authorization: `Bearer ${relayKey.trim()}` };

  function stopRun() {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
  }

  async function run() {
    if (!model || busy) return;
    if (credentialMode !== "account" && !relayKey.trim()) return;
    if (capability !== "audio.stt" && !prompt.trim()) return;
    if (capability === "audio.stt" && !file) return;

    let extra: Record<string, unknown> = {};
    if (extraJson.trim()) {
      try {
        const parsed = JSON.parse(extraJson) as unknown;
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          setExtraError(t("dashboard.models.probe.extraParamsJsonObject"));
          return;
        }
        extra = parsed as Record<string, unknown>;
      } catch {
        setExtraError(t("dashboard.models.probe.extraParamsInvalidJson"));
        return;
      }
    }
    setExtraError(null);
    setBusy(true);
    setOutcome(null);
    setCall(null);
    const started = Date.now();
    // A number input still hands back a string, and `Number("")` is 0. Keep the
    // rate out of the request unless it is a real number, so a half-typed field
    // asks the vendor for its default instead of for speed 0. `JSON.stringify`
    // would turn NaN into null and the route would refuse the whole request.
    const parsedSpeed = speed.trim() ? Number(speed) : undefined;
    const speedValue = parsedSpeed !== undefined && Number.isFinite(parsedSpeed) ? parsedSpeed : undefined;
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let res: Response;
      let record: CallRecord;
      if (credentialMode === "account") {
        // No bearer token exists on this path, so the call goes through the
        // server. Speech recognition is the one capability that carries a file,
        // and the route takes multipart for it — the same shape the public
        // endpoint takes — so every capability can spend the account.
        if (isStt && file) {
          const form = new FormData();
          form.append("model", model);
          form.append("file", file);
          if (language) form.append("language", language);
          res = await fetch("/api/assistant/test-media", {
            method: "POST",
            body: form,
            signal: controller.signal,
          });
          record = {
            method: "POST",
            url: "/api/assistant/test-media",
            body: { model, file: file.name, ...(language ? { language } : {}), ...extra },
          };
        } else {
          const body = {
            capability,
            model,
            prompt,
            ...(size ? { size } : {}),
            ...(capability === "video.generate"
              ? {
                  duration: Number(duration) || DEFAULT_VIDEO_DURATION,
                  ...(ratio ? { ratio } : {}),
                }
              : capability === "music.generate" && duration.trim()
                ? { duration: Number(duration) }
                : {}),
            ...(voice ? { voice } : {}),
            ...(capability === "audio.tts" && speedValue !== undefined ? { speed: speedValue } : {}),
            ...(Object.keys(extra).length > 0 ? { extra } : {}),
          };
          res = await fetch("/api/assistant/test-media", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: controller.signal,
          });
          record = {
            method: "POST",
            url: "/api/assistant/test-media",
            headers: { "Content-Type": "application/json" },
            body,
          };
        }
      } else if (capability === "image.generate") {
        const body = { model, prompt, n: 1, size, ...extra };
        res = await fetch(`${base}/v1/images/generations`, {
          method: "POST",
          headers: auth,
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        record = { method: "POST", url: `${base}/v1/images/generations`, headers: auth, body };
      } else if (capability === "video.generate") {
        // Both video specs require `duration`, and MiniMax's H3 additionally
        // refuses an omitted/adaptive `ratio` with a bare field-path error.
        // Sending neither means the form's first click is always a 400 about a
        // field the user cannot see.
        const body = {
          model,
          prompt,
          n: 1,
          duration: Number(duration) || DEFAULT_VIDEO_DURATION,
          ...(ratio ? { ratio } : {}),
          ...extra,
        };
        res = await fetch(`${base}/v1/videos/generations`, {
          method: "POST",
          headers: auth,
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        record = { method: "POST", url: `${base}/v1/videos/generations`, headers: auth, body };
      } else if (capability === "music.generate") {
        const body = {
          model,
          prompt,
          n: 1,
          ...(duration.trim() ? { duration: Number(duration) } : {}),
          ...extra,
        };
        res = await fetch(`${base}/v1/audio/music`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${relayKey.trim()}` },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        record = { method: "POST", url: `${base}/v1/audio/music`, headers: auth, body };
      } else if (capability === "audio.tts") {
        const body = {
          model,
          input: prompt,
          response_format: "mp3",
          ...(voice ? { voice } : {}),
          ...(speedValue !== undefined ? { speed: speedValue } : {}),
          ...extra,
        };
        res = await fetch(`${base}/v1/audio/speech`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${relayKey.trim()}` },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        record = { method: "POST", url: `${base}/v1/audio/speech`, headers: auth, body };
      } else {
        const form = new FormData();
        form.append("model", model);
        if (file) form.append("file", file);
        if (language) form.append("language", language);
        for (const [key, value] of Object.entries(extra)) {
          form.append(key, typeof value === "string" ? value : JSON.stringify(value));
        }
        res = await fetch(`${base}/v1/audio/transcriptions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${relayKey.trim()}` },
          body: form,
          signal: controller.signal,
        });
        record = {
          method: "POST",
          url: `${base}/v1/audio/transcriptions`,
          headers: { Authorization: `Bearer ${relayKey.trim()}` },
          body: { model, file: file?.name, ...(language ? { language } : {}), ...extra },
        };
      }

      const ms = Date.now() - started;
      const responseHeaders = Object.fromEntries(res.headers.entries());

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        setOutcome({ kind: "error", status: res.status, body: text.slice(0, 1200), ms });
        setCall({
          ...record,
          status: res.status,
          latencyMs: ms,
          responseHeaders,
          responseBody: text,
        });
        return;
      }

      if (capability === "audio.tts") {
        // The endpoint answers with bytes, so hand them straight to an <audio>
        // via an object URL rather than trying to JSON-parse them.
        const blob = await res.blob();
        setOutcome({
          kind: "audio",
          url: URL.createObjectURL(blob),
          contentType: blob.type || res.headers.get("content-type") || "audio/mpeg",
          ms,
        });
        setCall({
          ...record,
          status: res.status,
          latencyMs: ms,
          responseHeaders,
          responseBody: `[audio ${blob.size} bytes, ${blob.type || responseHeaders["content-type"] || "audio/mpeg"}]`,
        });
        return;
      }

      const raw = await res.text().catch(() => "");
      let json: unknown = null;
      try {
        json = JSON.parse(raw) as unknown;
      } catch {
        /* leave null and show the raw text in the inspector */
      }
      /**
       * One reader for both credential paths.
       *
       * The account route answers `{ ok, data: { urls, images, text } }`; the
       * public endpoints answer the OpenAI shape `{ data: [{ url | b64_json }] }`.
       * Reading both with the public-shape reader — which is what this page used
       * to do — turned a successful 26-second account-path image into
       * "（没有产物）", and printed a transcription envelope as the transcript.
       */
      const result = readMediaTestResult(json);

      if (capability === "image.generate") {
        setOutcome({ kind: "image", urls: result.urls, images: result.images, ms });
      } else if (capability === "audio.stt") {
        setOutcome({ kind: "text", text: result.text || JSON.stringify(json), ms });
      } else if (capability === "music.generate") {
        setOutcome({ kind: "music", payload: json, urls: result.urls, ms });
      } else {
        setOutcome({ kind: "video", payload: json, urls: result.urls, ms });
      }
      setCall({
        ...record,
        status: res.status,
        latencyMs: ms,
        responseHeaders,
        responseBody: json ?? raw,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setOutcome(null);
        return;
      }
      setOutcome({
        kind: "error",
        status: 0,
        body: err instanceof Error ? err.message : String(err),
        ms: Date.now() - started,
      });
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  const isStt = capability === "audio.stt";
  const hasCredential = configMode === "account" || Boolean(relayKey.trim());
  const canRun = Boolean(model) && hasCredential && !busy && (isStt ? Boolean(file) : Boolean(prompt.trim()));

  const content = (
    <div className="space-y-4">
        {/* Same reason as on the chat tester: the key belongs to the panel that
            decides which credential a call spends, and this card was showing a
            second one that the account path would quietly ignore. */}
        <CredentialChoice
          mode={credentialMode}
          onModeChange={(next) => setConfigMode(next)}
          relayKey={relayKey}
          onRelayKeyChange={setRelayKey}
          modeLabels={{ account: labels.configAccount, key: labels.configKey }}
          keyFieldLabel={labels.configKey}
          extraOption={{
            label: labels.configOther,
            selected: configMode === "other",
            onSelect: () => setConfigMode("other"),
          }}
          hideKeyField={configMode === "other"}
          variant="select"
        />

        {configMode !== "other" && (
          <EndpointLine
            label={labels.endpointLabel}
            url={
              configMode === "account"
                ? "/api/assistant/test-media"
                : `${base}${MEDIA_PATHS[capability] ?? "/v1/images/generations"}`
            }
          />
        )}

        {configMode === "other" ? (
          <OtherMediaProbe labels={labels.otherLabels} rawLabels={labels.rawLabels} />
        ) : (
          <>

        <div className="space-y-1.5">
          <label htmlFor="media-model" className="block text-sm font-medium text-foreground">
            {labels.model}
          </label>
          {/* Closed, like the chat tester's. See the note in ModelTester: the
              datalist version let a model be typed that this list has no
              capability for, and the tester has nothing to send it to. */}
          <select
            id="media-model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            {models.length === 0 && <option value="">—</option>}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id} · {CAP_LABEL[m.capability] ?? m.capability}
              </option>
            ))}
          </select>
          {current && (
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <Badge tone="primary">{CAP_LABEL[current.capability] ?? current.capability}</Badge>
              <span>{current.provider}</span>
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="media-prompt" className="block text-sm font-medium text-foreground">
            {isStt ? labels.audioFile : labels.prompt}
          </label>
          {isStt ? (
            <input
              id="media-prompt"
              type="file"
              accept="audio/*"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              /* Bordered like every other field here. The bare native control
                 next to bordered inputs read as a component that had lost its
                 box rather than as a file picker. */
              className="block w-full cursor-pointer rounded-md border border-input bg-background px-3 py-1.5 text-sm file:mr-3 file:cursor-pointer file:rounded file:border-0 file:bg-muted file:px-2 file:py-1 file:text-xs"
            />
          ) : (
            <textarea
              id="media-prompt"
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={labels.promptPlaceholder}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {capability === "image.generate" && (
            <Input
              label={labels.size}
              value={size}
              onChange={(e) => setSize(e.target.value)}
              placeholder="1024x1024"
            />
          )}
          {(capability === "video.generate" || capability === "music.generate") && (
            <Input
              label={labels.duration}
              hint={labels.durationHint}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
            />
          )}
          {capability === "video.generate" && (
            <div className="space-y-1.5">
              <label htmlFor="media-ratio" className="block text-sm font-medium text-foreground">
                {labels.ratio}
              </label>
              <select
                id="media-ratio"
                value={ratio}
                onChange={(e) => setRatio(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {VIDEO_RATIOS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          )}
          {capability === "audio.tts" && (
            /*
              The rate control.

              `speed` is a real vendor parameter (MiniMax: `voice_setting.speed`,
              OpenAI: `speed`) and the one thing people ask for most after the
              voice: "read it at 0.95". It used to be reachable only through the
              public API, so the tester could produce a clip and still not answer
              "what does 0.95 sound like". Empty means "vendor default" — the
              spec maps it with `$ifPresent`, so nothing is sent.
            */
            <Input
              label={labels.speed}
              hint={labels.speedHint}
              type="number"
              inputMode="decimal"
              min={0.25}
              max={4}
              step={0.05}
              placeholder="1"
              value={speed}
              onChange={(e) => setSpeed(e.target.value)}
            />
          )}
          {capability === "audio.tts" && (
            /*
              The voice picker.

              A voice id is a value that is **really forwarded to the vendor**,
              so a free-text box that accepts anything is a field that mostly
              produces 400s — and the list of voices this deployment actually
              has is the difference between "pick one" and "guess one". The
              catalogue is the same one `/v1/audio/voices` returns.

              The manual box stays, because a catalogue is not the same thing
              as completeness: a provider whose listing could not be read
              contributes nothing, and a vendor voice that was cloned after the
              last listing is not in it either.
            */
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="media-voice" className="block text-sm font-medium text-foreground">
                {labels.voice}
              </label>

              {applicableVoiceList.length > 0 && (
                <select
                  id="media-voice"
                  value={voiceCustom ? CUSTOM_VOICE : voice}
                  onChange={(e) => {
                    if (e.target.value === CUSTOM_VOICE) {
                      setVoiceCustom(true);
                      return;
                    }
                    setVoiceCustom(false);
                    setVoice(e.target.value);
                  }}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {applicableVoiceList.map((v) => (
                    <option key={`${v.provider}/${v.id}`} value={v.id}>
                      {v.name ? `${v.name} · ${v.id}` : v.id}
                    </option>
                  ))}
                  <option value={CUSTOM_VOICE}>{labels.voiceCustom}</option>
                </select>
              )}

              {(applicableVoiceList.length === 0 || voiceCustom) && (
                <Input
                  id="media-voice-custom"
                  value={voice}
                  onChange={(e) => {
                    // Typing is a decision, and the catalogue must not undo it:
                    // the list arriving a moment later would otherwise replace
                    // what was just typed with the first voice it happens to have.
                    setVoiceCustom(true);
                    setVoice(e.target.value);
                  }}
                  hint={labels.voiceHint}
                />
              )}

              {applicableVoiceList.length > 0 && !voiceCustom && (
                <p className="text-xs text-muted-foreground">{labels.voiceListHint}</p>
              )}
              {voicesLoading && (
                <p className="text-xs text-muted-foreground">{labels.voiceLoading}</p>
              )}
              {voicesError && (
                <p className="text-xs text-destructive">
                  {labels.voiceFailed.replace("{reason}", voicesError)}
                </p>
              )}
              {voicesUnavailable.length > 0 && (
                /* A short list must not read as "that is all of them". */
                <p className="text-xs text-muted-foreground">
                  {labels.voiceUnavailable.replace(
                    "{names}",
                    voicesUnavailable.join(t("common.listSeparator")),
                  )}
                </p>
              )}
              {voices !== null && applicableVoiceList.length === 0 && !voicesError && (
                <p className="text-xs text-muted-foreground">{labels.voiceEmpty}</p>
              )}
            </div>
          )}
          {isStt && (
            /* Language only ever renders for speech recognition, where it is
               the grid's only child - so spanning the row is what a lone field
               filling half a card always looked like a mistake. */
            <div className="sm:col-span-2">
              <Input
                label={labels.language}
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                placeholder="zh"
              />
            </div>
          )}
        </div>

        <details className="rounded-md border border-border px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium text-foreground">
            {t("dashboard.models.media.extraParameters")}
          </summary>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {t("dashboard.models.media.extraHint")}
          </p>
          <textarea
            rows={2}
            value={extraJson}
            onChange={(e) => {
              setExtraJson(e.target.value);
              setExtraError(null);
            }}
            spellCheck={false}
            placeholder='{"seed":42,"negative_prompt":"blurry"}'
            className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs"
          />
          {extraError && <p className="mt-1 text-xs text-destructive">{extraError}</p>}
        </details>

        {/* The button and its reasons were on one line, so two hints and a
            button ended up shoulder to shoulder reading as one run-on line.
            The reasons belong under the button. */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={run} disabled={!canRun}>
              {labels.run}
            </Button>
            {busy && (
              <Button variant="outline" onClick={stopRun}>
                {t("dashboard.models.gateway.stop")}
              </Button>
            )}
          </div>
          {/*
            The wait, made visible.

            A video generation is tens of seconds to minutes with no percentage
            to show, and the only thing on screen used to be a button whose
            label changed. This is KDE's busy progress bar: the work is real,
            the total is unknown, and a bar that sits still reads as a hung
            page. The hint says how long this usually takes, so the reader
            knows whether to wait or to go look at the logs.
          */}
          {busy && (
            <Progress
              className="pt-1"
              label={elapsedLabel}
              hint={labels.progressHint}
            />
          )}
          {credentialMode === "key" && !relayKey.trim() && (
            <p className="text-xs text-muted-foreground">{labels.needsKey}</p>
          )}
          {capability && !isStt && !prompt.trim() && (
            <p className="text-xs text-muted-foreground">{labels.needsPrompt}</p>
          )}
          {isStt && !file && <p className="text-xs text-muted-foreground">{labels.needsFile}</p>}
        </div>

        {outcome && (
          <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3 text-sm">
            <p className="text-xs text-muted-foreground">
              {outcome.kind === "error" ? labels.failed : ""} {outcome.ms} ms
            </p>

            {outcome.kind === "error" && (
              <pre className="overflow-x-auto whitespace-pre-wrap break-words text-xs text-destructive">
                {outcome.status ? `HTTP ${outcome.status}\n` : ""}
                {outcome.body}
              </pre>
            )}

            {outcome.kind === "image" && (
              <>
                {outcome.urls.length > 0 || outcome.images.length > 0 ? (
                  <div className="space-y-2">
                    {outcome.urls.map((u, i) => (
                      <div key={u} className="space-y-1">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={u} alt={labels.imageResult} className="max-h-80 rounded-md" />
                        <ArtifactDownload
                          src={u}
                          filename={downloadFileName(u, i, "png")}
                          label={labels.download}
                        />
                      </div>
                    ))}
                    {/* Base64 artifacts are drawn, not counted: a vendor that
                        answers `image_base64` (MiniMax with
                        `response_format: "base64"`, OpenAI's `b64_json`) used to
                        be reported as "1 张 base64 图片" with no picture. */}
                    {outcome.images.map((src, i) => (
                      <div key={`b64-${i}`} className="space-y-1">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={src} alt={labels.imageResult} className="max-h-80 rounded-md" />
                        <ArtifactDownload
                          src={src}
                          filename={downloadFileName(src, outcome.urls.length + i, "png")}
                          label={labels.download}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">{labels.empty}</p>
                )}
              </>
            )}

            {outcome.kind === "audio" && (
              // eslint-disable-next-line jsx-a11y/media-has-caption
              <audio controls src={outcome.url} className="w-full" />
            )}

            {outcome.kind === "text" && (
              <p className="whitespace-pre-wrap break-words">{outcome.text || labels.empty}</p>
            )}

            {outcome.kind === "music" && (
              <>
                {outcome.urls.length > 0 ? (
                  <div className="space-y-2">
                    {outcome.urls.map((u, i) => (
                      <div key={u} className="space-y-1">
                        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                        <audio controls src={u} className="w-full" />
                        <ArtifactDownload
                          src={u}
                          filename={downloadFileName(u, i, "mp3")}
                          label={labels.download}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <pre className="overflow-x-auto whitespace-pre-wrap break-words text-xs">
                    {JSON.stringify(outcome.payload, null, 2)?.slice(0, 2000) ?? labels.empty}
                  </pre>
                )}
              </>
            )}

            {outcome.kind === "video" && (
              <>
                {outcome.urls.length > 0 ? (
                  <div className="space-y-2">
                    {outcome.urls.map((u, i) => (
                      <div key={u} className="space-y-1">
                        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                        <video controls src={u} className="max-h-80 w-full rounded-md" />
                        <ArtifactDownload
                          src={u}
                          filename={downloadFileName(u, i, "mp4")}
                          label={labels.download}
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <pre className="overflow-x-auto whitespace-pre-wrap break-words text-xs">
                    {JSON.stringify(outcome.payload, null, 2)?.slice(0, 2000) ?? labels.empty}
                  </pre>
                )}
              </>
            )}
          </div>
        )}
        {call && <CallInspector call={call} />}
          </>
        )}
    </div>
  );

  if (embedded) return content;
  return (
    <Card>
      <CardHeader title={labels.title} description={labels.desc} />
      {content}
    </Card>
  );
}
