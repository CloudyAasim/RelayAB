import { apiFetch } from "@/lib/client/api";

export interface UserApiKey {
  id: string; label: string; enabled: boolean; forceDisabled?: boolean;
  allowedModels: string[]; expiresAt: string | null; lastUsedAt: string | null;
  createdAt: string; [key: string]: unknown;
}

export const meApi = {
  profile: (input: { displayName?: string; timezone?: string }) =>
    apiFetch<{ user: unknown }>("/api/me/profile", { method: "PATCH", body: input }),
  listKeys: () => apiFetch<{ keys: UserApiKey[] }>("/api/me/keys"),
  createKey: (input: { label: string; expiresAt?: string | null; allowedModels?: string[] }) =>
    apiFetch<{ key: UserApiKey; plainKey: string }>("/api/me/keys", { method: "POST", body: input }),
  updateKey: (id: string, input: { label?: string; enabled?: boolean; expiresAt?: string | null; allowedModels?: string[] }) =>
    apiFetch<{ key: UserApiKey }>(`/api/me/keys/${id}`, { method: "PATCH", body: input }),
  deleteKey: (id: string) => apiFetch<{ deletedKeyId: string }>(`/api/me/keys/${id}`, { method: "DELETE" }),
  searchTest: (input: { query: string; limit?: number; service?: string }) =>
    apiFetch<{ results: unknown[]; credits: number; remaining: number | null; latencyMs: number }>("/api/me/search-test", { method: "POST", body: input }),
};
