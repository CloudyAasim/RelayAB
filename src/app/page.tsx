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

const HOW_STEPS = [
  "welcome.how.step1",
  "welcome.how.step2",
  "welcome.how.step3",
  "welcome.how.step4",
] as const;

const USER_LINES = ["welcome.users.line1", "welcome.users.line2", "welcome.users.line3"] as const;
const ADMIN_LINES = ["welcome.admins.line1", "welcome.admins.line2", "welcome.admins.line3"] as const;

/**
 * The public entry: a message paired with the live protocol terminal, then a
 * short how-it-works flow and a user/admin capability guide. Real guidance
 * only — no invented figures or marketing bands.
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
        <div className="mx-auto flex h-14 w-full max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-8">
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

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 sm:px-8">
        <section className="grid gap-8 py-10 sm:py-14 lg:grid-cols-12 lg:items-center lg:gap-10">
          <div className="flex min-w-0 flex-col gap-5 lg:col-span-5">
            <h1 className="max-w-xl text-3xl font-semibold leading-[1.1] tracking-[-0.02em] [text-wrap:balance] sm:text-4xl">
              {t("welcome.title")}
            </h1>
            <p className="max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
              {t("welcome.subtitle")}
            </p>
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
          </div>
          <div className="min-w-0 lg:col-span-7">
            <ProtocolTerminal origin={origin} openaiBase={openaiBase} />
          </div>
        </section>

        <section className="border-t border-border py-10 sm:py-12">
          <h2 className="text-xl font-semibold tracking-[-0.01em]">{t("welcome.how.title")}</h2>
          <ol className="mt-6 grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
            {HOW_STEPS.map((step, index) => (
              <li key={step} className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-xs font-semibold text-primary">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3 className="text-sm font-semibold">{t(`${step}.title`)}</h3>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t(`${step}.body`)}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="border-t border-border py-10 sm:py-12">
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 sm:gap-0">
            <div className="min-w-0 sm:pr-8">
              <h2 className="text-xl font-semibold tracking-[-0.01em]">{t("welcome.users.title")}</h2>
              <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
                {USER_LINES.map((line) => (
                  <li key={line}>{t(line)}</li>
                ))}
              </ul>
            </div>
            <div className="min-w-0 border-t border-border pt-8 sm:border-l sm:border-t-0 sm:pl-8 sm:pt-0">
              <h2 className="text-xl font-semibold tracking-[-0.01em]">{t("welcome.admins.title")}</h2>
              <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
                {ADMIN_LINES.map((line) => (
                  <li key={line}>{t(line)}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}