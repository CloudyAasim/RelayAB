import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { resolvePublicUrl } from "@/lib/public-url";
import { getSiteBrand } from "@/lib/site";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { ThemeToggle } from "@/components/layouts/ThemeToggle";
import { ArrowRight, BookOpen, LayoutDashboard, Server } from "lucide-react";
import { CopyEndpoint } from "./CopyEndpoint";

// The canonical lives here rather than in the root layout: inherited from
// there, every other page would claim to *be* the landing page. (Open Graph is
// replaced wholesale rather than merged, so its fields stay in the layout.)
// The title is the configured site name, not a constant.
export async function generateMetadata() {
  const brand = await getSiteBrand();
  return {
    title: { absolute: brand.name },
    alternates: { canonical: "/" },
  };
}

/**
 * The page personalises itself for a signed-in visitor ("signed in as ..."),
 * and it reads the locale cookie. Keep it explicitly dynamic so a future
 * refactor can never let Next.js prerender or cache one user's identity into a
 * response served to someone else.
 */
export const dynamic = "force-dynamic";

/**
 * Public welcome / landing page.
 *
 * Deliberately NOT a redirect. Before this existed, `/` bounced anonymous
 * visitors straight to /login, which meant someone handed the URL had no idea
 * what they were looking at or where to get a key. Now `/` explains the
 * service, publishes the endpoint they will need, and offers one obvious way
 * in for both signed-in and signed-out visitors.
 */
export default async function WelcomePage() {
  const [{ t }, brand] = await Promise.all([getT(), getSiteBrand()]);

  // A missing/invalid config must not take the landing page down — it is the
  // page people see when something is wrong.
  let origin = "";
  try {
    origin = await resolvePublicUrl();
  } catch {
    origin = "";
  }
  const openaiBase = origin ? `${origin}/v1` : "";

  const user = await getCurrentUser().catch(() => null);
  const consoleHref = user?.role === "admin" ? "/admin" : "/dashboard";
  const steps = [
    {
      title: t("welcome.how.step1.title"),
      body: t("welcome.how.step1.body"),
    },
    {
      title: t("welcome.how.step2.title"),
      body: t("welcome.how.step2.body"),
    },
    {
      title: t("welcome.how.step3.title"),
      body: t("welcome.how.step3.body"),
    },
    {
      title: t("welcome.how.step4.title"),
      body: t("welcome.how.step4.body"),
    },
  ];

  return (
    <div className="relative flex-1 bg-background">
      <div className="absolute right-4 top-4 z-10 sm:right-6 sm:top-6">
        <ThemeToggle />
      </div>

      <div className="mx-auto max-w-5xl px-4 pb-16 pt-16 sm:px-6 sm:pb-20 sm:pt-24">
        <section className="flex flex-col items-center text-center">
          <div className="mb-6 flex items-center gap-2.5 sm:mb-8 sm:gap-3">
            {brand.appIconUrl ? (
              <img
                src={brand.appIconUrl}
                alt=""
                className="h-10 w-10 rounded-lg object-contain sm:h-12 sm:w-12"
              />
            ) : (
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground sm:h-12 sm:w-12">
                <Server className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden />
              </div>
            )}
            <span className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
              {brand.name}
            </span>
          </div>

          <h1 className="max-w-3xl text-3xl font-semibold leading-tight tracking-tight text-foreground sm:text-5xl">
            {t("welcome.title")}
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:mt-5 sm:text-lg">
            {brand.description || t("welcome.subtitle")}
          </p>

          <div className="mt-8 flex w-full flex-col items-center gap-3 sm:mt-10 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center">
            {user ? (
              <Link href={consoleHref} className="w-full sm:w-auto">
                <Button size="lg" className="w-full sm:w-auto">
                  <LayoutDashboard className="mr-2 h-4 w-4" aria-hidden />
                  {t("welcome.enterConsole")}
                </Button>
              </Link>
            ) : (
              <Link href="/login" className="w-full sm:w-auto">
                <Button size="lg" className="w-full sm:w-auto">
                  {t("welcome.signIn")}
                  <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
                </Button>
              </Link>
            )}
            <Link href="/docs" className="w-full sm:w-auto">
              <Button size="lg" variant="outline" className="w-full sm:w-auto">
                <BookOpen className="mr-2 h-4 w-4" aria-hidden />
                {t("welcome.readDocs")}
              </Button>
            </Link>
          </div>

          {user && (
            <p className="mt-4 text-xs text-muted-foreground">
              {t("welcome.signedInAs", { name: user.displayName ?? user.username })}
            </p>
          )}
        </section>

        {openaiBase && (
          <section className="mx-auto mt-12 max-w-2xl sm:mt-16" aria-labelledby="endpoint-heading">
            <h2 id="endpoint-heading" className="sr-only">
              {t("welcome.endpointLabel")}
            </h2>
            <CopyEndpoint
              label={t("welcome.endpointLabel")}
              value={openaiBase}
              hint={t("welcome.endpointHint")}
            />
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <Badge tone="neutral">OpenAI</Badge>
              <Badge tone="neutral">Anthropic Messages</Badge>
              <Badge tone="neutral">Gemini</Badge>
            </div>
          </section>
        )}

        <section className="mt-16 sm:mt-24" aria-labelledby="how-heading">
          <h2
            id="how-heading"
            className="text-center text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
          >
            {t("welcome.how.title")}
          </h2>
          <ol className="mt-8 grid gap-6 sm:mt-10 sm:grid-cols-2 sm:gap-8 lg:grid-cols-4">
            {steps.map((step, index) => (
              <li key={step.title} className="border-t border-border pt-4">
                <span className="text-xs font-medium tabular-nums text-muted-foreground" aria-hidden>
                  {index + 1}
                </span>
                <h3 className="mt-2 text-base font-semibold text-foreground">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-16 grid gap-10 border-t border-border pt-10 sm:mt-24 sm:grid-cols-2 sm:gap-16">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {t("welcome.users.title")}
            </h2>
            <ul className="mt-4 space-y-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
              <li>{t("welcome.users.line1")}</li>
              <li>{t("welcome.users.line2")}</li>
              <li>{t("welcome.users.line3")}</li>
            </ul>
          </div>
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              {t("welcome.admins.title")}
            </h2>
            <ul className="mt-4 space-y-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
              <li>{t("welcome.admins.line1")}</li>
              <li>{t("welcome.admins.line2")}</li>
              <li>{t("welcome.admins.line3")}</li>
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
