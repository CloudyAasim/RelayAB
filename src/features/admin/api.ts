import { apiFetch } from "@/lib/client/api";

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
  searchSettings: {
    get: () => apiFetch<{ config: unknown; stored: { creditsPerCall: number | null; defaultServiceId: string | null }; maxResults: number }>("/api/admin/search/settings"),
    update: (input: { creditsPerCall?: number; defaultServiceId?: string | null }) =>
      apiFetch<{ config: unknown }>("/api/admin/search/settings", { method: "PUT", body: input }),
  },
  /**
   * Media providers and their declarative adapter specs.
   *
   * The credential is write-only in both directions: it goes out on create and
   * on an update that carries one, and `toPublicMediaProvider` means the
   * answer never brings it back.
   */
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
  mediaProviders: {
    create: (input: Record<string, unknown>) =>
      apiFetch<{ provider: unknown }>("/api/admin/media-providers", { method: "POST", body: input }),
    update: (id: string, input: Record<string, unknown>) =>
      apiFetch<{ provider: unknown }>(`/api/admin/media-providers/${id}`, { method: "PATCH", body: input }),
    remove: (id: string) =>
      apiFetch<{ deletedProviderId: string }>(`/api/admin/media-providers/${id}`, { method: "DELETE" }),
  },
  otherProviders: {
    create: (input: Record<string, unknown>) => apiFetch<{ plan: unknown }>("/api/admin/other-providers", { method: "POST", body: input }),
    update: (id: string, input: Record<string, unknown>) =>
      apiFetch<{ plan: unknown }>(`/api/admin/other-providers/${id}`, { method: "PATCH", body: input }),
    remove: (id: string) => apiFetch<{ deletedPlanId: string }>(`/api/admin/other-providers/${id}`, { method: "DELETE" }),
  },
};
