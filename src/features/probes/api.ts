import { apiFetch } from "@/lib/client/api";

export const probesApi = {
  chat: <T = unknown>(input: Record<string, unknown>) => apiFetch<T>("/api/probes/chat", { method: "POST", body: input }),
  media: <T = unknown>(input: Record<string, unknown>) => apiFetch<T>("/api/probes/media", { method: "POST", body: input }),
  search: <T = unknown>(input: Record<string, unknown>) => apiFetch<T>("/api/probes/search", { method: "POST", body: input }),
  raw: <T = unknown>(input: Record<string, unknown>) => apiFetch<T>("/api/probes/raw", { method: "POST", body: input }),
  upstream: <T = unknown>(input: Record<string, unknown>) => apiFetch<T>("/api/probes/upstream", { method: "POST", body: input }),
};
