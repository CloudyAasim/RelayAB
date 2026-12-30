import { apiFetch } from "@/lib/client/api";

export const adminApi = {
  searchSettings: {
    get: () => apiFetch<{ config: unknown; stored: { creditsPerCall: number | null; defaultServiceId: string | null }; maxResults: number }>("/api/admin/search/settings"),
    update: (input: { creditsPerCall?: number; defaultServiceId?: string | null }) =>
      apiFetch<{ config: unknown }>("/api/admin/search/settings", { method: "PUT", body: input }),
  },
  otherProviders: {
    create: (input: Record<string, unknown>) => apiFetch<{ plan: unknown }>("/api/admin/other-providers", { method: "POST", body: input }),
    update: (id: string, input: Record<string, unknown>) =>
      apiFetch<{ plan: unknown }>(`/api/admin/other-providers/${id}`, { method: "PATCH", body: input }),
    remove: (id: string) => apiFetch<{ deletedPlanId: string }>(`/api/admin/other-providers/${id}`, { method: "DELETE" }),
  },
};
