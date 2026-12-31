/**
 * app/api/probes/media/route.ts
 *
 *   POST /api/probes/media
 *   Body: { capability, baseUrl, apiKey, model, prompt?, size?, voice?, duration?, n?, dataUrl?, path? }
 *
 * Test one media endpoint of an arbitrary vendor. The key is not stored; large
 * binary answers are returned as a data URL so the page can show or download
 * them without a second request.
 */
import { MediaProbeInputSchema, type MediaProbeCapability, type MediaProbeInput } from "@/lib/api/contracts/probes";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";

export const dynamic = "force-dynamic";

const DEFAULT_PATHS: Record<MediaProbeCapability, string> = {
  "image.generate": "/images/generations",
  "video.generate": "/videos/generations",
  "audio.tts": "/audio/speech",
  "audio.stt": "/audio/transcriptions",
  "music.generate": "/music/generations",
};

const MAX_BINARY = 12 * 1024 * 1024;

function endpointFor(baseUrl: string, capability: MediaProbeCapability, path?: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  const suffix = path?.trim() || DEFAULT_PATHS[capability];
  return `${base}${suffix.startsWith("/") ? "" : "/"}${suffix}`;
}

function protocolProblem(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? null : "只支持 http / https";
  } catch {
    return "API 地址不是合法 URL";
  }
}

function parseDataUrl(dataUrl: string): { mime: string; bytes: Uint8Array } | null {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
  if (!match) return null;
  const mime = match[1] || "application/octet-stream";
  const payload = match[3];
  try {
    if (match[2]) {
      const buffer = Buffer.from(payload, "base64");
      if (buffer.byteLength > MAX_BINARY) return null;
      return { mime, bytes: new Uint8Array(buffer) };
    }
    return { mime, bytes: new TextEncoder().encode(decodeURIComponent(payload)) };
  } catch {
    return null;
  }
}

async function buildRequest(
  capability: MediaProbeCapability,
  input: MediaProbeInput,
  endpoint: string,
): Promise<{ init: RequestInit } | { error: string }> {
  const headers: Record<string, string> = { Authorization: `Bearer ${input.apiKey}` };

  if (capability === "audio.stt") {
    const file = input.dataUrl ? parseDataUrl(input.dataUrl) : null;
    if (!file) return { error: "语音转写需要一个音频文件" };
    const form = new FormData();
    form.append("model", input.model);
    form.append("file", new Blob([file.bytes as unknown as BlobPart], { type: file.mime }), "audio");
    if (input.prompt?.trim()) form.append("prompt", input.prompt.trim());
    if (input.language) form.append("language", input.language);
    return { init: { method: "POST", headers, body: form } };
  }

  headers["Content-Type"] = "application/json";
  const body: Record<string, unknown> = { model: input.model };
  if (input.prompt !== undefined) body.prompt = input.prompt;
  if (input.n !== undefined) body.n = input.n;
  if (input.size) body.size = input.size;
  if (input.duration !== undefined) body.duration = input.duration;
  if (input.voice) body.voice = input.voice;
  if (input.negativePrompt) body.negative_prompt = input.negativePrompt;
  if (input.seed !== undefined) body.seed = input.seed;

  if (capability === "audio.tts") {
    // The speech endpoint calls the text `input`, not `prompt`.
    body.input = input.prompt ?? "";
    body.voice = input.voice || "alloy";
    if (input.speed !== undefined) body.speed = input.speed;
    if (input.responseFormat) body.response_format = input.responseFormat;
    delete body.prompt;
  }

  return {
    init: {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(240_000),
    },
  };
}

export const POST = defineRoute({
  auth: "user",
  handler: async ({ req }) => {
    const input = await readBody(req, MediaProbeInputSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) => error.issues[0]?.message ?? "参数不合法",
    });

    const endpoint = endpointFor(input.baseUrl, input.capability, input.path);
    const problem = protocolProblem(endpoint);
    if (problem) {
      return fail("bad_endpoint", problem, 400);
    }

    const built = await buildRequest(input.capability, input, endpoint);
    if ("error" in built) {
      return fail("bad_request", built.error, 400);
    }

    const started = Date.now();
    let res: Response;
    try {
      res = await fetch(endpoint, { ...built.init, signal: AbortSignal.timeout(240_000) });
    } catch (err) {
      return ok({
        endpoint,
        ok: false,
        status: 0,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    const latencyMs = Date.now() - started;
    const contentType = res.headers.get("content-type") ?? "";

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return ok({ endpoint, ok: false, status: res.status, latencyMs, contentType, error: text.slice(0, 4000) });
    }

    if (contentType.includes("application/json") || contentType.includes("text/")) {
      const text = await res.text().catch(() => "");
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        /* text below */
      }
      return ok({
        endpoint,
        ok: true,
        status: res.status,
        latencyMs,
        contentType,
        json,
        text: json ? undefined : text.slice(0, 8000),
      });
    }

    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > MAX_BINARY) {
      return ok({
        endpoint,
        ok: false,
        status: res.status,
        latencyMs,
        contentType,
        error: "响应超过 12MB，无法在页面上展示",
      });
    }
    const base64 = Buffer.from(buffer).toString("base64");
    return ok({
      endpoint,
      ok: true,
      status: res.status,
      latencyMs,
      contentType,
      dataUrl: `data:${contentType.split(";")[0] || "application/octet-stream"};base64,${base64}`,
      bytes: buffer.byteLength,
    });
  },
});