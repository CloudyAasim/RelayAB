"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { useT } from "@/components/i18n/I18nProvider";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { Lock, User as UserIcon, ArrowRight } from "lucide-react";

/** The sign-in form. The page around it is a server component so it can read the site brand. */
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
        setError(
          apiErrorMessage(t, data?.error?.code, data?.error?.message ?? t("login.failed")),
        );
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
    <Card>
      {/* No description: the form below is labelled 用户名 and 密码, and
          the button says 登录. */}
      <CardHeader title={t("login.signIn")} />
      {/*
        `method="post"` is a security requirement, not decoration: the
        default for a form is GET, so before hydration (or with JS off)
        the browser would navigate to `/login?username=…&password=…`,
        spilling the password into history, proxy logs and the Referer
        header. The React handler still owns the real submit path.
      */}
      <form onSubmit={onSubmit} method="post" className="space-y-4">
        <div className="space-y-1">
          <label htmlFor="username" className="block text-sm font-medium text-foreground">
            {t("login.username")}
          </label>
          <div className="relative">
            <UserIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="username"
              name="username"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="pl-9"
            />
          </div>
        </div>
        <div className="space-y-1">
          <label htmlFor="password" className="block text-sm font-medium text-foreground">
            {t("login.password")}
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pl-9"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}

        <Button type="submit" loading={loading} className="w-full rounded-lg bg-primary text-primary-foreground">
          {loading ? null : (
            <>
              {t("login.submit")}
              <ArrowRight className="ml-2 h-4 w-4" />
            </>
          )}
        </Button>
      </form>

      {/*
        The two questions a person actually has on this page, answered
        before they ask them.

        "I do not have an account" and "I forgot my password" both end
        in "ask an administrator" — and until this line existed, the only
        way to find that out was to submit the form and get an error.
        Two quiet lines, no extra chrome, and the dead end is not a dead
        end any more.
      */}
      <div className="space-y-1.5 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
        <p>{t("login.noAccount")}</p>
        <p>{t("login.forgotPassword")}</p>
      </div>
    </Card>
  );
}
