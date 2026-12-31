import { apiFetch, type ApiFetchOptions } from "@/lib/client/api";

export interface AssistantThreadView {
  id: string;
  title: string;
  updatedAt: string;
  webSearch: boolean | null;
}

export interface AssistantCredentialState {
  created: boolean;
  enabled: boolean;
  createdAt: string | null;
  usable: boolean;
  promptMuted: boolean;
  promptClosed: boolean;
}

export interface AssistantActionView {
  id: string;
  kind: string;
  targetId: string | null;
  summary: string;
  diff: string;
  status: "pending" | "applied" | "rejected" | "failed";
  result: string | null;
  createdAt: string;
}

export interface AssistantSecureKeyMeta {
  id: string;
  label: string;
  status: "awaiting" | "stored";
  expiresAt: string;
  enteredAt: string | null;
  expired: boolean;
}

export interface AssistantSearchProbeResult {
  results?: unknown[];
  shapeOk?: boolean;
  itemCount?: number;
  latencyMs?: number;
  endpoint?: string;
}

export interface AssistantRefreshModelsResult {
  updated: number;
  seen: number;
  outcomes: Array<{
    providerId: string;
    name: string;
    ok: boolean;
    updated: number;
    seen: number;
    error?: string;
  }>;
}

export interface AssistantArtifactMeta {
  bytes: number | null;
  contentType: string | null;
}

export interface AssistantVoiceCatalogue {
  voices: unknown[];
  unavailable: unknown[];
}

type SignalOptions = Pick<ApiFetchOptions, "signal">;

/**
 * Domain client for the authenticated `/api/assistant/*` surface.
 *
 * JSON methods use the shared envelope. Streaming chat, the account model
 * tester and the account media tester return the untouched Response because
 * their callers inspect the real status/headers/body and, for streams, must
 * read the bytes directly.
 */
export const assistantApi = {
  settings: {
    get: (opts?: SignalOptions) =>
      apiFetch<{ settings: unknown }>("/api/assistant/settings", opts),
    update: (input: object, opts?: SignalOptions) =>
      apiFetch<{ settings: unknown }>("/api/assistant/settings", {
        method: "PUT",
        body: input,
        ...opts,
      }),
    remove: (opts?: SignalOptions) =>
      apiFetch<{ deleted: true }>("/api/assistant/settings", {
        method: "DELETE",
        ...opts,
      }),
    probe: (input: { baseUrl: string; apiKey: string; extraHeaders?: Record<string, string> }, opts?: SignalOptions) =>
      apiFetch<{ probe: { ok: boolean; models: string[]; status: number; error?: string } }>(
        "/api/assistant/settings",
        { method: "POST", body: input, ...opts },
      ),
  },
  credentials: {
    get: (opts?: SignalOptions) =>
      apiFetch<AssistantCredentialState>("/api/assistant/credentials", opts),
    mutate: (action: string, opts?: SignalOptions) =>
      apiFetch<AssistantCredentialState>("/api/assistant/credentials", {
        method: "POST",
        body: { action },
        ...opts,
      }),
  },
  actions: {
    list: (status?: string, opts?: SignalOptions) =>
      apiFetch<{ actions: AssistantActionView[] }>("/api/assistant/actions", {
        ...opts,
        query: { status },
      }),
    decide: (id: string, decision: "approve" | "reject", opts?: SignalOptions) =>
      apiFetch<{ status: "applied" | "rejected"; providerId?: string; planId?: string }>(
        `/api/assistant/actions/${encodeURIComponent(id)}`,
        { method: "POST", body: { decision }, ...opts },
      ),
  },
  secureKeys: {
    get: (id: string, opts?: SignalOptions) =>
      apiFetch<{ key: AssistantSecureKeyMeta }>(
        `/api/assistant/secure-keys/${encodeURIComponent(id)}`,
        opts,
      ),
    submit: (id: string, secret: string, opts?: SignalOptions) =>
      apiFetch<{ key: AssistantSecureKeyMeta }>(
        `/api/assistant/secure-keys/${encodeURIComponent(id)}`,
        { method: "POST", body: { secret }, ...opts },
      ),
    remove: (id: string, opts?: SignalOptions) =>
      apiFetch<{ deleted: true }>(
        `/api/assistant/secure-keys/${encodeURIComponent(id)}`,
        { method: "DELETE", ...opts },
      ),
  },
  threads: {
    list: (opts?: SignalOptions) =>
      apiFetch<{ threads: AssistantThreadView[]; activeThreadId: string | null }>(
        "/api/assistant/threads",
        opts,
      ),
    get: (id: string, opts?: SignalOptions) =>
      apiFetch<{ thread: AssistantThreadView; messages: unknown[] }>(
        `/api/assistant/threads/${encodeURIComponent(id)}`,
        opts,
      ),
    create: (opts?: SignalOptions) =>
      apiFetch<{ thread: AssistantThreadView }>("/api/assistant/threads", {
        method: "POST",
        ...opts,
      }),
    update: (id: string, input: { title?: string; webSearch?: boolean }, opts?: SignalOptions) =>
      apiFetch<{ thread: AssistantThreadView }>(
        `/api/assistant/threads/${encodeURIComponent(id)}`,
        { method: "PATCH", body: input, ...opts },
      ),
    remove: (id: string, opts?: SignalOptions) =>
      apiFetch<{ deleted: true }>(
        `/api/assistant/threads/${encodeURIComponent(id)}`,
        { method: "DELETE", ...opts },
      ),
    cancel: (id: string, opts?: SignalOptions) =>
      apiFetch<{ cancelled: boolean }>(
        `/api/assistant/threads/${encodeURIComponent(id)}/cancel`,
        { method: "POST", ...opts },
      ),
    stream: (id: string, opts?: SignalOptions) =>
      apiFetch<Response>(`/api/assistant/threads/${encodeURIComponent(id)}/stream`, {
        ...opts,
        rawResponse: true,
      }),
  },
  attachments: {
    start: (input: { name: string; contentType: string; size: number; totalChunks: number }, opts?: SignalOptions) =>
      apiFetch<{ uploadId: string; chunkBytes: number }>("/api/assistant/attachments", {
        method: "POST",
        body: input,
        ...opts,
      }),
    putChunk: (id: string, input: { index: number; data: string }, opts?: SignalOptions) =>
      apiFetch<{ received: number }>(
        `/api/assistant/attachments/${encodeURIComponent(id)}`,
        { method: "PUT", body: input, ...opts },
      ),
    remove: (id: string, opts?: SignalOptions) =>
      apiFetch<Response>(
        `/api/assistant/attachments/${encodeURIComponent(id)}`,
        { method: "DELETE", rawResponse: true, ...opts },
      ),
  },
  chat: (input: object, opts?: SignalOptions) =>
    apiFetch<Response>("/api/assistant/chat", {
      method: "POST",
      body: input,
      rawResponse: true,
      ...opts,
    }),
  voice: {
    speak: (input: { text: string; voice?: string | null; relayKey?: string }, opts?: SignalOptions) =>
      apiFetch<{ audioBase64: string; contentType: string }>("/api/assistant/voice/speak", {
        method: "POST",
        body: input,
        ...opts,
      }),
    transcribe: (input: { audio: string; language?: string; relayKey?: string }, opts?: SignalOptions) =>
      apiFetch<{ text: string }>("/api/assistant/voice/transcribe", {
        method: "POST",
        body: input,
        ...opts,
      }),
  },
  voices: (opts?: SignalOptions) =>
    apiFetch<AssistantVoiceCatalogue>("/api/assistant/voices", opts),
  testModel: (input: object, opts?: SignalOptions) =>
    apiFetch<Response>("/api/assistant/test-model", {
      method: "POST",
      body: input,
      rawResponse: true,
      ...opts,
    }),
  testMedia: (input: FormData | object, opts?: SignalOptions) =>
    apiFetch<Response>("/api/assistant/test-media", {
      method: "POST",
      body: input,
      rawResponse: true,
      ...opts,
    }),
  searchSettings: {
    probe: (input: { baseUrl: string; apiKey?: string }, opts?: SignalOptions) =>
      apiFetch<AssistantSearchProbeResult>("/api/assistant/search-settings", {
        method: "POST",
        body: input,
        ...opts,
      }),
  },
  refreshModels: (opts?: SignalOptions) =>
    apiFetch<AssistantRefreshModelsResult>("/api/assistant/refresh-models", {
      method: "POST",
      ...opts,
    }),
  artifacts: {
    meta: (id: string, opts?: SignalOptions) =>
      apiFetch<AssistantArtifactMeta>(
        `/api/assistant/artifacts/${encodeURIComponent(id)}?meta=1`,
        opts,
      ),
  },
};