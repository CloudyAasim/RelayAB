import { apiFetch, type ApiFetchOptions } from "@/lib/client/api";

export interface UserApiKey {
  id: string; label: string; enabled: boolean; forceDisabled?: boolean;
  allowedModels: string[]; expiresAt: string | null; lastUsedAt: string | null;
  createdAt: string; [key: string]: unknown;
}

/**
 * What `POST /api/me/search-test` answers with: one billed search, plus what
 * it cost and what balance it left behind. The search tester renders the whole
 * record, so the shape is declared here rather than re-declared per caller.
 */
export interface SearchTestResult {
  provider: string;
  backend: string;
  query: string;
  results: Array<{ title: string; url: string; snippet: string }>;
  latencyMs: number;
  /** Whole credits this call cost. */
  credits: number;
  /** The account's remaining balance after the call. */
  remaining: number | null;
  billed?: boolean;
}

type MeCallOptions = Pick<ApiFetchOptions, "onResponse">;

export const meApi = {
  profile: (input: { displayName?: string; timezone?: string }, opts?: MeCallOptions) =>
    apiFetch<{ user: unknown }>("/api/me/profile", { method: "PATCH", body: input, ...opts }),
  listKeys: (opts?: MeCallOptions) =>
    apiFetch<{ keys: UserApiKey[] }>("/api/me/keys", { ...opts }),
  createKey: (input: { label: string; expiresAt?: string | null; allowedModels?: string[] }, opts?: MeCallOptions) =>
    apiFetch<{ key: UserApiKey; plainKey: string }>("/api/me/keys", { method: "POST", body: input, ...opts }),
  listPlanKeys: (planId: string, opts?: MeCallOptions) =>
    apiFetch<{ keys: UserApiKey[]; planId: string }>(
      `/api/me/plans/${encodeURIComponent(planId)}/keys`,
      { ...opts },
    ),
  createPlanKey: (
    planId: string,
    input: { label?: string; expiresAt?: string | null },
    opts?: MeCallOptions,
  ) =>
    apiFetch<{ key: UserApiKey; plainKey: string; planId: string }>(
      `/api/me/plans/${encodeURIComponent(planId)}/keys`,
      { method: "POST", body: input, ...opts },
    ),
  updateKey: (id: string, input: { label?: string; enabled?: boolean; expiresAt?: string | null; allowedModels?: string[] }, opts?: MeCallOptions) =>
    apiFetch<{ key: UserApiKey }>(`/api/me/keys/${id}`, { method: "PATCH", body: input, ...opts }),
  deleteKey: (id: string, opts?: MeCallOptions) => apiFetch<{ deletedId: string }>(`/api/me/keys/${id}`, { method: "DELETE", ...opts }),
  searchTest: (input: { query: string; limit?: number; service?: string }, opts?: MeCallOptions) =>
    apiFetch<SearchTestResult>("/api/me/search-test", { method: "POST", body: input, ...opts }),
};
