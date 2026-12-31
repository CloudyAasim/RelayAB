import { apiFetch, type ApiFetchOptions } from "@/lib/client/api";

/**
 * What `POST /api/probes/raw` answers with: the upstream exchange, verbatim.
 *
 * An upstream failure is *not* an envelope failure here — the route reports it
 * inside `data` (`ok: false`, `status`, `error`), so the diagnostics survive
 * the trip through `apiFetch`.
 */
export interface RawProbeResult {
  url: string;
  method: string;
  status: number;
  ok: boolean;
  latencyMs: number;
  contentType?: string;
  text?: string;
  error?: string;
}

/** What the upstream probes answer with. */
export interface ProbeResult {
  mode?: string;
  endpoint?: string;
  ok: boolean;
  httpStatus?: number;
  status?: number;
  latencyMs: number;
  models?: string[];
  response?: string;
  answer?: string;
  finishReason?: string | null;
  totalTokens?: number | null;
  error?: string;
  json?: unknown;
  text?: string;
}

export interface MediaProbeResult {
  endpoint: string;
  ok: boolean;
  status: number;
  latencyMs: number;
  contentType?: string;
  json?: unknown;
  text?: string;
  dataUrl?: string;
  error?: string;
}

export interface SearchProbeResult {
  endpoint: string;
  ok: boolean;
  status: number;
  latencyMs: number;
  json?: unknown;
  text?: string;
  error?: string;
}

export interface ChatProbeInput {
  baseUrl: string;
  apiKey: string;
  model: string;
  prompt?: string;
  messages?: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  path?: string;
  parameters?: Record<string, unknown>;
  extraHeaders?: Record<string, string>;
}

type ProbeCallOptions = Pick<ApiFetchOptions, "onResponse">;

export const probesApi = {
  chat: <T = unknown>(input: Record<string, unknown>, opts?: ProbeCallOptions) =>
    apiFetch<T>("/api/probes/chat", { method: "POST", body: input, ...opts }),
  media: (input: Record<string, unknown>, opts?: ProbeCallOptions) =>
    apiFetch<MediaProbeResult>("/api/probes/media", { method: "POST", body: input, ...opts }),
  search: (input: Record<string, unknown>, opts?: ProbeCallOptions) =>
    apiFetch<SearchProbeResult>("/api/probes/search", { method: "POST", body: input, ...opts }),
  raw: <T = unknown>(input: Record<string, unknown>, opts?: ProbeCallOptions) =>
    apiFetch<T>("/api/probes/raw", { method: "POST", body: input, ...opts }),
  upstream: <T = unknown>(input: Record<string, unknown>, opts?: ProbeCallOptions) =>
    apiFetch<T>("/api/probes/upstream", { method: "POST", body: input, ...opts }),

  /** The escape hatch: send exactly what the vendor documents, see what came back. */
  rawRequest: (
    input: { method: string; url: string; headers?: Record<string, string>; body?: string },
    opts?: ProbeCallOptions,
  ) => apiFetch<RawProbeResult>("/api/probes/raw", { method: "POST", body: input, ...opts }),

  /** List an upstream's models (or run the older non-parameter chat probe). */
  upstreamProbe: (
    input: {
      baseUrl: string;
      apiKey: string;
      mode?: "list" | "chat";
      model?: string;
      prompt?: string;
      extraHeaders?: Record<string, string>;
    },
    opts?: ProbeCallOptions,
  ) => apiFetch<ProbeResult>("/api/probes/upstream", { method: "POST", body: input, ...opts }),

  /** One chat call, non-streaming only. */
  chatProbe: (input: ChatProbeInput, opts?: ProbeCallOptions) =>
    apiFetch<ProbeResult>("/api/probes/chat", { method: "POST", body: { ...input, stream: false }, ...opts }),

  /**
   * The streaming sibling returns the untouched Response so the caller can
   * read the upstream SSE framing, headers and keep-alives directly.
   */
  chatStream: (input: ChatProbeInput) =>
    apiFetch<Response>("/api/probes/chat", {
      method: "POST",
      body: { ...input, stream: true },
      rawResponse: true,
    }),
};
