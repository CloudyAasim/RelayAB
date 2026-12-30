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
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-border px-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground">
          <Server className="h-4 w-4" aria-hidden />
          <span>{brand.name}</span>
        </Link>
        <ThemeToggle />
      </header>

      <main className="flex flex-1 overflow-hidden">
        <div className="mx-auto grid w-full max-w-5xl grid-cols-1 gap-10 overflow-y-auto px-5 py-8 sm:px-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:gap-16 lg:overflow-hidden">
          <section className="hidden min-w-0 lg:block">
            <p className="font-mono text-xs uppercase tracking-[0.16em] text-primary">
              {brand.name}
            </p>
            <h1 className="mt-5 font-serif text-5xl font-medium leading-[0.98] tracking-tight text-foreground">
              {brand.description || t("login.pageTitle")}
            </h1>
            <div className="mt-8 max-w-md space-y-4 border-t border-border pt-5 text-sm leading-relaxed text-muted-foreground">
              <p>{t("meta.description")}</p>
              {endpoint && (
                <p className="break-all font-mono text-xs text-foreground">{endpoint}</p>
              )}
            </div>
          </section>

          <section className="w-full max-w-sm justify-self-center lg:justify-self-end">
            <div className="mb-8 lg:hidden">
              <h1 className="font-serif text-3xl font-medium tracking-tight">
                {brand.name}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {brand.description || t("login.pageTitle")}
              </p>
            </div>
            <h2 className="font-serif text-3xl font-medium tracking-tight text-foreground sm:text-4xl">
              {t("login.signIn")}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">{brand.description || t("login.pageTitle")}</p>
            <LoginForm />
            <p className="mt-8 border-t border-border pt-4 text-xs text-muted-foreground">
              {t("login.footnote")}
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
