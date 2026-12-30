"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";

export function LoginForm() {
  const router = useRouter();
  const t = useT();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = (await res.json().catch(() => null)) as
        | {
            ok: boolean;
            data?: { user?: { role?: string } };
            error?: { code?: string; message?: string };
          }
        | null;
      if (!data?.ok) {
        setError(apiErrorMessage(t, data?.error?.code, data?.error?.message ?? t("login.failed")));
        return;
      }
      if (data.data?.user?.role === "admin") router.push("/admin");
      else router.push("/dashboard");
      router.refresh();
    } catch {
      setError(t("login.networkError"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} method="post" className="space-y-4">
      <div className="space-y-1.5">
        <label htmlFor="username" className="block text-sm font-medium text-foreground">
          {t("login.username")}
        </label>
        <Input
          id="username"
          name="username"
          autoComplete="username"
          autoFocus
          disabled={loading}
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className="font-mono"
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="password" className="block text-sm font-medium text-foreground">
          {t("login.password")}
        </label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          disabled={loading}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="font-mono"
        />
      </div>

      {error && (
        <div
          role="alert"
          aria-live="polite"
          className="rounded-sm border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </div>
      )}

      <Button type="submit" loading={loading} className="w-full">
        {loading ? null : t("login.submit")}
      </Button>
    </form>
  );
}
