"use client";

export interface ApiClientErrorShape {
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
  details?: unknown;
}

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;
  readonly fieldErrors?: Record<string, string[]>;
  readonly details?: unknown;

  constructor(status: number, error: ApiClientErrorShape) {
    super(error.message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = error.code;
    this.fieldErrors = error.fieldErrors;
    this.details = error.details;
  }
}

export interface ApiResponseSnapshot {
  status: number;
  headers: Record<string, string>;
  /** Parsed JSON when possible, otherwise the raw text (or null for an empty body). */
  body: unknown;
}

export type ApiResponseHandler = (response: ApiResponseSnapshot) => void;

type Json = Record<string, unknown>;

export interface ApiFetchOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
  headers?: HeadersInit;
  signal?: AbortSignal;
  cache?: RequestCache;
  /** Return the raw body text (downloads / non-envelope legacy endpoints). */
  raw?: boolean;
  /**
   * Receive the actual response status, headers and parsed/text body for both
   * successful and failed envelope calls. This runs before ApiClientError is
   * thrown, so diagnostics can still show the real failure exchange.
   */
  onResponse?: ApiResponseHandler;
  /**
   * Return the untouched Response, including its body stream, instead of
   * parsing an envelope. Use this for SSE and other streaming endpoints.
   */
  rawResponse?: boolean;
  /** Stream-oriented alias for rawResponse. */
  stream?: boolean;
}

function withQuery(path: string, query?: ApiFetchOptions["query"]): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${path}${path.includes("?") ? "&" : "?"}${qs}` : path;
}

async function parseResponseBody(res: Response): Promise<{ text: string; body: unknown }> {
  const text = await res.text().catch(() => "");
  if (!text) return { text, body: null };
  try {
    return { text, body: JSON.parse(text) };
  } catch {
    return { text, body: text };
  }
}

export async function apiFetch<T>(path: string, opts: ApiFetchOptions = {}): Promise<T> {
  const {
    method = "GET",
    body,
    query,
    headers,
    signal,
    cache = "no-store",
    raw,
    onResponse,
    rawResponse,
    stream,
  } = opts;
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const res = await fetch(withQuery(path, query), {
    method,
    cache,
    signal,
    headers: {
      ...(isForm || body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(headers ?? {}),
    },
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
  });

  if (rawResponse || stream) {
    return res as unknown as T;
  }

  const responseHeaders = Object.fromEntries(res.headers.entries());

  if (raw) {
    const { text } = await parseResponseBody(res);
    onResponse?.({ status: res.status, headers: responseHeaders, body: text });
    if (!res.ok) {
      throw new ApiClientError(res.status, { code: "http_error", message: `HTTP ${res.status}` });
    }
    return text as T;
  }

  const { body: responseBody } = await parseResponseBody(res);
  onResponse?.({ status: res.status, headers: responseHeaders, body: responseBody });

  const envelope = (responseBody && typeof responseBody === "object" ? responseBody : {}) as {
    ok?: boolean;
    data?: T;
    error?: Partial<ApiClientErrorShape> | string;
  };

  if (!res.ok || envelope.ok === false || envelope.data === undefined) {
    const rawError = envelope.error;
    const error: ApiClientErrorShape =
      rawError && typeof rawError === "object"
        ? {
            code: rawError.code ?? "http_error",
            message: rawError.message ?? `HTTP ${res.status}`,
            fieldErrors: rawError.fieldErrors,
            details: rawError.details,
          }
        : typeof rawError === "string"
          ? { code: "http_error", message: rawError }
          : { code: "http_error", message: `HTTP ${res.status}` };
    throw new ApiClientError(res.status, error);
  }
  return envelope.data;
}

export function isApiClientError(err: unknown): err is ApiClientError {
  return err instanceof ApiClientError;
}

export function errorDetails(err: unknown): ApiClientErrorShape {
  if (err instanceof ApiClientError) {
    return { code: err.code, message: err.message, fieldErrors: err.fieldErrors, details: err.details };
  }
  return { code: "network_error", message: err instanceof Error ? err.message : "Network error" };
}

export function asJson(value: unknown): Json {
  return value && typeof value === "object" ? (value as Json) : {};
}
