import { apiFetch } from "@/lib/client/api";

export interface AdminProviderProbeResult {
  reachable: boolean;
  status?: number;
  httpStatus?: number;
  latencyMs?: number;
  path?: string;
  models?: unknown[];
  detail?: string;
  notice?: string;
  attempted?: Array<{ path: string; status: number; error?: string }>;
}

export interface AdminProviderTestResult {
  method: string;
  reachable: boolean;
  httpStatus: number;
  latencyMs: number;
  detail?: string;
}

export interface AdminSearchProviderTestResult {
  providerId: string;
  provider: string;
  backend: string;
  query: string;
  results: Array<{ title: string; url: string; snippet?: string }>;
  latencyMs: number;
  credits: number;
  remaining: number | null;
  billed: boolean;
}

export interface AdminPlanProbeRequest {
  id?: string;
  baseUrl?: string;
  apiKey?: string;
  probePath?: string;
}

export interface AdminPlanProbeResult {
  ok: boolean;
  status: number;
  latencyMs: number;
  path?: string;
  body?: unknown;
  errorCode?: "network";
  errorDetail?: string;
}

export const adminApi = {
  groups: {
    create: (input: {
      name: string;
      description?: string | null;
      allowedModels?: string[] | null;
      allowedSearchProviders?: string[] | null;
      allowedPlans?: string[];
    }) => apiFetch<{ group: unknown }>("/api/admin/groups", { method: "POST", body: input }),
    update: (id: string, input: {
      name?: string;
      description?: string | null;
      allowedModels?: string[] | null;
      allowedSearchProviders?: string[] | null;
      allowedPlans?: string[];
    }) => apiFetch<{ group: unknown }>(`/api/admin/groups/${encodeURIComponent(id)}`, { method: "PATCH", body: input }),
    remove: (id: string) => apiFetch<{ deletedGroupId: string }>(`/api/admin/groups/${encodeURIComponent(id)}`, { method: "DELETE" }),
    setDefault: (groupId: string | null) => apiFetch<{ defaultGroupId: string | null }>("/api/admin/groups/default", { method: "PUT", body: { groupId } }),
  },
  users: {
    create: (input: object) =>
      apiFetch<{ user: unknown; generatedPassword?: string }>("/api/admin/users", { method: "POST", body: input }),
    update: (id: string, input: object) =>
      apiFetch<{ user: unknown }>(`/api/admin/users/${encodeURIComponent(id)}`, { method: "PATCH", body: input }),
    remove: (id: string) =>
      apiFetch<{ deletedUserId: string }>(`/api/admin/users/${encodeURIComponent(id)}`, { method: "DELETE" }),
  },
  announcements: {
    create: (input: object) =>
      apiFetch<{ announcement: unknown }>("/api/admin/announcements", { method: "POST", body: input }),
    update: (id: string, input: object) =>
      apiFetch<{ announcement: unknown }>(`/api/admin/announcements/${encodeURIComponent(id)}`, { method: "PATCH", body: input }),
    remove: (id: string) =>
      apiFetch<{ deletedAnnouncementId: string }>(`/api/admin/announcements/${encodeURIComponent(id)}`, { method: "DELETE" }),
  },
  settings: {
    update: (input: object) =>
      apiFetch<{ settings: unknown }>("/api/admin/settings", { method: "PUT", body: input }),
  },
  modelConfig: {
    update: (input: object) =>
      apiFetch<{ models: number; notes: number }>("/api/admin/model-config", { method: "POST", body: input }),
  },
  searchSettings: {
    get: () => apiFetch<{ config: unknown; stored: { creditsPerCall: number | null; defaultServiceId: string | null }; maxResults: number }>("/api/admin/search/settings"),
    update: (input: { creditsPerCall?: number; defaultServiceId?: string | null }) =>
      apiFetch<{ config: unknown }>("/api/admin/search/settings", { method: "PUT", body: input }),
  },
  /**
   * Chat providers. Credentials are write-only: create carries one, update
   * carries one only when the operator typed a replacement, and public DTOs
   * never return it.
   */
  providers: {
    list: () => apiFetch<{ providers: unknown[] }>("/api/admin/providers"),
    get: (id: string) => apiFetch<{ provider: unknown }>(`/api/admin/providers/${encodeURIComponent(id)}`),
    create: (input: object) =>
      apiFetch<{ provider: unknown }>("/api/admin/providers", { method: "POST", body: input }),
    update: (id: string, input: object) =>
      apiFetch<{ provider: unknown }>(`/api/admin/providers/${encodeURIComponent(id)}`, { method: "PATCH", body: input }),
    remove: (id: string) =>
      apiFetch<{ deletedProviderId: string }>(`/api/admin/providers/${encodeURIComponent(id)}`, { method: "DELETE" }),
    probe: (input: object) =>
      apiFetch<AdminProviderProbeResult>("/api/admin/providers/probe", { method: "POST", body: input }),
    test: (id: string) =>
      apiFetch<AdminProviderTestResult>(`/api/admin/providers/${encodeURIComponent(id)}/test`, { method: "POST" }),
    syncModels: (id: string) =>
      apiFetch<AdminProviderProbeResult>(`/api/admin/providers/${encodeURIComponent(id)}/models`, { method: "POST" }),
  },
  searchProviders: {
    create: (input: object) =>
      apiFetch<{ provider: unknown }>("/api/admin/search-providers", { method: "POST", body: input }),
    update: (id: string, input: object) =>
      apiFetch<{ provider: unknown }>(`/api/admin/search-providers/${encodeURIComponent(id)}`, { method: "PATCH", body: input }),
    remove: (id: string) =>
      apiFetch<{ deletedProviderId: string }>(`/api/admin/search-providers/${encodeURIComponent(id)}`, { method: "DELETE" }),
    test: (id: string, input: { query: string; limit?: number }) =>
      apiFetch<AdminSearchProviderTestResult>(`/api/admin/search-providers/${encodeURIComponent(id)}/test`, {
        method: "POST",
        body: input,
      }),
  },
  plans: {
    create: (input: object) =>
      apiFetch<{ plan: unknown }>("/api/admin/plans", { method: "POST", body: input }),
    update: (id: string, input: object) =>
      apiFetch<{ plan: unknown }>(`/api/admin/plans/${encodeURIComponent(id)}`, { method: "PATCH", body: input }),
    remove: (id: string) =>
      apiFetch<{ deletedPlanId: string }>(`/api/admin/plans/${encodeURIComponent(id)}`, { method: "DELETE" }),
    probe: (input: AdminPlanProbeRequest) =>
      apiFetch<AdminPlanProbeResult>("/api/admin/plans/probe", { method: "POST", body: input }),
  },
  /**
   * Admin key management.
   *
   * `create` answers with the plaintext key exactly once — nothing else in the
   * API ever returns it — and `toggle` carries the admin override
   * (`forceDisabled`) next to the key's own switch.
   */
  keys: {
    create: (input: {
      userId: string;
      label: string;
      expiresAt?: string | null;
      allowedModels?: string[];
    }) => apiFetch<{ key: unknown; plainKey: string }>("/api/admin/keys", { method: "POST", body: input }),
    update: (id: string, input: { label?: string; expiresAt?: string | null; allowedModels?: string[] }) =>
      apiFetch<{ key: unknown }>(`/api/admin/keys/${id}`, { method: "PATCH", body: input }),
    toggle: (id: string, input: { enabled?: boolean; forceDisabled?: boolean }) =>
      apiFetch<{ key: unknown }>(`/api/admin/keys/${id}/toggle`, { method: "POST", body: input }),
    remove: (id: string) => apiFetch<{ deletedKeyId: string }>(`/api/admin/keys/${id}`, { method: "DELETE" }),
  },
  /**
   * Media providers and their declarative adapter specs.
   *
   * The credential is write-only in both directions: it goes out on create and
   * on an update that carries one, and `toPublicMediaProvider` means the
   * answer never brings it back.
   */
  mediaProviders: {
    create: (input: object) =>
      apiFetch<{ provider: unknown }>("/api/admin/media-providers", { method: "POST", body: input }),
    update: (id: string, input: object) =>
      apiFetch<{ provider: unknown }>(`/api/admin/media-providers/${id}`, { method: "PATCH", body: input }),
    remove: (id: string) =>
      apiFetch<{ deletedProviderId: string }>(`/api/admin/media-providers/${id}`, { method: "DELETE" }),
  },
  otherProviders: {
    create: (input: object) => apiFetch<{ plan: unknown }>("/api/admin/other-providers", { method: "POST", body: input }),
    update: (id: string, input: object) =>
      apiFetch<{ plan: unknown }>(`/api/admin/other-providers/${id}`, { method: "PATCH", body: input }),
    remove: (id: string) => apiFetch<{ deletedPlanId: string }>(`/api/admin/other-providers/${id}`, { method: "DELETE" }),
  },
};