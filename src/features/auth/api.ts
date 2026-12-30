import { apiFetch } from "@/lib/client/api";

export interface SessionUser { id: string; username: string; displayName?: string; role: "admin" | "user"; timezone: string; }
export const authApi = {
  login: (input: { username: string; password: string }) =>
    apiFetch<{ user: SessionUser }>("/api/auth/login", { method: "POST", body: input }),
  logout: () => apiFetch<{ ok: true }>("/api/auth/logout", { method: "POST" }),
  me: () => apiFetch<{ user: SessionUser }>("/api/auth/me"),
  changePassword: (input: { currentPassword: string; newPassword: string; confirmPassword: string }) =>
    apiFetch<{ changed: true }>("/api/auth/password", { method: "POST", body: input }),
};
