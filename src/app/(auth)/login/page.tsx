import Link from "next/link";
import { ThemeToggle } from "@/components/layouts/ThemeToggle";
import { getT } from "@/lib/i18n/server";
import { getSiteBrand } from "@/lib/site";
import { resolvePublicUrl } from "@/lib/public-url";
import { Server } from "lucide-react";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("login.pageTitle") };
}

export default async function LoginPage() {
  const [{ t }, brand] = await Promise.all([getT(), getSiteBrand()]);
  let endpoint = "";
  try {
    endpoint = `${await resolvePublicUrl()}/v1`;
  } catch {
    endpoint = "";
  }

  return (
    <div className="fixed inset-0 flex flex-col bg-background">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 text-sm font-medium text-foreground">
          <span className="flex h-6 w-6 items-center justify-center rounded-sm bg-primary text-primary-foreground">
            <Server className="h-3.5 w-3.5" aria-hidden />
          </span>
          {brand.name}
        </Link>
        <div className="flex items-center gap-3">
          {endpoint && (
            <span className="hidden font-mono text-xs text-muted-foreground sm:inline">{endpoint}</span>
          )}
          <ThemeToggle />
        </div>
      </header>

      <main className="flex flex-1 items-start justify-center overflow-y-auto px-4 py-10 sm:items-center sm:py-12">
        <div className="w-full max-w-sm">
          <div className="mb-6">
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-primary">ACCESS</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-[-0.03em] text-foreground">
              {t("login.signIn")}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {brand.description || t("login.pageTitle")}
            </p>
          </div>
          <div className="rounded-md border border-border bg-card p-5 sm:p-6">
            <LoginForm />
          </div>
          <p className="mt-5 text-center font-mono text-xs text-muted-foreground">
            {t("login.footnote")}
          </p>
        </div>
      </main>
    </div>
  );
}
