import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { resolvePublicUrl } from "@/lib/public-url";
import { getSiteBrand } from "@/lib/site";
import { buttonVariants } from "@/components/ui/Button";
import { ThemeToggle } from "@/components/layouts/ThemeToggle";
import { ArrowRight, BookOpen, LayoutDashboard, LogIn, Server } from "lucide-react";
import { cn } from "@/lib/utils";
import { ProtocolTerminal } from "./ProtocolTerminal";

export async function generateMetadata() {
  const brand = await getSiteBrand();
  return {
    title: { absolute: brand.name },
    alternates: { canonical: "/" },
  };
}

export const dynamic = "force-dynamic";

const FOCUS_RING =
  "rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/**
 * A protocol-use entry, not a marketing page: brand, one headline, the way in
 * (sign in or console), docs and the live terminal for this deployment.
 */
export default async function WelcomePage() {
  const [{ t }, brand] = await Promise.all([getT(), getSiteBrand()]);
  let origin = "";
  try {
    origin = await resolvePublicUrl();
  } catch {
    origin = "";
  }
  const openaiBase = origin ? `${origin}/v1` : "";
  const user = await getCurrentUser().catch(() => null);
  const consoleHref = user?.role === "admin" ? "/admin" : "/dashboard";

  return (
    <div className="flex flex-1 flex-col bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-background">
        <div className="mx-auto flex h-14 w-full max-w-[880px] items-center justify-between gap-4 px-4 sm:px-8">
          <Link href="/" className={cn("flex h-11 min-w-0 items-center gap-2.5", FOCUS_RING)}>
            {brand.appIconUrl ? (
              <img src={brand.appIconUrl} alt="" className="h-7 w-7 shrink-0 rounded-sm object-contain" />
            ) : (
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground">
                <Server className="h-4 w-4" aria-hidden />
              </span>
            )}
            <span className="truncate text-sm font-semibold tracking-tight">{brand.name}</span>
          </Link>
          <nav className="flex shrink-0 items-center gap-1 sm:gap-2">
            <Link
              href={user ? consoleHref : "/login"}
              aria-label={user ? t("welcome.enterConsole") : t("welcome.signIn")}
              title={user ? t("welcome.enterConsole") : t("welcome.signIn")}
              className={cn(
                "inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:h-9 sm:w-9",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              )}
            >
              {user ? (
                <LayoutDashboard className="h-4 w-4" aria-hidden />
              ) : (
                <LogIn className="h-4 w-4" aria-hidden />
              )}
            </Link>
            <Link
              href="/docs"
              aria-label={t("welcome.readDocs")}
              title={t("welcome.readDocs")}
              className={cn(
                "inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:h-9 sm:w-9",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              )}
            >
              <BookOpen className="h-4 w-4" aria-hidden />
            </Link>
            <ThemeToggle />
          </nav>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[880px] flex-1 flex-col px-4 sm:px-8">
        <section className="my-auto flex w-full flex-col gap-5 py-10 sm:gap-6 sm:py-14">
          <h1 className="max-w-xl text-3xl font-semibold leading-[1.1] tracking-[-0.02em] [text-wrap:balance] sm:text-4xl">
            {t("welcome.title")}
          </h1>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {user ? (
              <Link
                href={consoleHref}
                className={cn(buttonVariants({ size: "lg" }), "w-full sm:w-auto")}
              >
                <LayoutDashboard className="mr-2 h-4 w-4" aria-hidden />
                {t("welcome.enterConsole")}
              </Link>
            ) : (
              <Link
                href="/login"
                className={cn(buttonVariants({ size: "lg" }), "w-full sm:w-auto")}
              >
                {t("welcome.signIn")}
                <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
              </Link>
            )}
            <Link
              href="/docs"
              className={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-full sm:w-auto")}
            >
              <BookOpen className="mr-2 h-4 w-4" aria-hidden />
              {t("welcome.readDocs")}
            </Link>
          </div>
          <ProtocolTerminal origin={origin} openaiBase={openaiBase} />
        </section>
      </main>
    </div>
  );
}
