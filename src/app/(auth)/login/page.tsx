import Link from "next/link";
import { ThemeToggle } from "@/components/layouts/ThemeToggle";
import { getT } from "@/lib/i18n/server";
import { getSiteBrand } from "@/lib/site";
import { supportContactHref } from "@/lib/site-brand";
import { Server, Home } from "lucide-react";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("login.pageTitle") };
}

export default async function LoginPage() {
  const [{ t }, brand] = await Promise.all([getT(), getSiteBrand()]);
  const supportHref = brand.supportContact ? supportContactHref(brand.supportContact) : null;

  return (
    /*
     * Fixed viewport, internal flex column.
     *
     * The trick to keeping this page from scrolling is:
     *  1. The outer wrapper is `fixed inset-0` — it owns the entire viewport.
     *  2. The header is `shrink-0` (fixed height).
     *  3. The main content uses `flex-1 overflow-hidden` and centers with
     *     `flex items-center justify-center`. The Card is allowed to use
     *     `overflow-y-auto` only as a safety net, but normally the content
     *     fits well below the header on every viewport >= 360px.
     */
    <div className="fixed inset-0 flex flex-col bg-background">
      {/* Header */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <Home className="h-4 w-4" />
          <span className="hidden sm:inline">{t("common.backToHome")}</span>
        </Link>
        <ThemeToggle />
      </header>

      {/* Main content - centered, locked to remaining space */}
      <main className="flex flex-1 items-center justify-center overflow-hidden px-4 py-8 sm:px-6">
        <div className="w-full max-w-sm sm:max-w-md">
          {/* Brand */}
          <div className="mb-6 text-center sm:mb-8">
            {brand.appIconUrl ? (
              <img
                src={brand.appIconUrl}
                alt={brand.name}
                className="mx-auto mb-3 h-11 w-11 rounded-lg object-contain sm:h-12 sm:w-12"
              />
            ) : (
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-lg bg-primary text-primary-foreground sm:h-12 sm:w-12">
                <Server className="h-5 w-5 sm:h-6 sm:w-6" />
              </div>
            )}
            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {brand.name}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {brand.description || t("login.pageTitle")}
            </p>
          </div>

          <LoginForm />

          {brand.supportContact && (
            <p className="mt-4 text-center text-xs text-muted-foreground">
              {t("footer.support")}:{" "}
              {supportHref ? (
                <a
                  href={supportHref}
                  target={supportHref.startsWith("http") ? "_blank" : undefined}
                  rel={supportHref.startsWith("http") ? "noreferrer noopener" : undefined}
                  className="font-medium text-foreground underline-offset-2 hover:underline"
                >
                  {brand.supportContact}
                </a>
              ) : (
                <span className="text-foreground">{brand.supportContact}</span>
              )}
            </p>
          )}

          <p className="mt-6 text-center text-xs text-muted-foreground">
            {t("login.footnote")}
          </p>
        </div>
      </main>
    </div>
  );
}
