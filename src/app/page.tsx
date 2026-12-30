import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { resolvePublicUrl } from "@/lib/public-url";
import { getSiteBrand } from "@/lib/site";
import { Button } from "@/components/ui/Button";
import { ThemeToggle } from "@/components/layouts/ThemeToggle";
import { BookOpen, LayoutDashboard, Server } from "lucide-react";
import { CopyEndpoint } from "./CopyEndpoint";

export async function generateMetadata() {
  const brand = await getSiteBrand();
  return {
    title: { absolute: brand.name },
    alternates: { canonical: "/" },
  };
}

export const dynamic = "force-dynamic";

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

  const steps = [
    { title: t("welcome.how.step1.title"), body: t("welcome.how.step1.body") },
    { title: t("welcome.how.step2.title"), body: t("welcome.how.step2.body") },
    { title: t("welcome.how.step3.title"), body: t("welcome.how.step3.body") },
    { title: t("welcome.how.step4.title"), body: t("welcome.how.step4.body") },
  ];

  const chapters = [
    { title: t("landing.flow.title"), body: t("landing.flow.body") },
    { title: t("landing.keys.title"), body: t("landing.keys.body") },
    { title: t("landing.catalog.title"), body: t("landing.catalog.body") },
    { title: t("landing.assistant.title"), body: t("landing.assistant.body") },
  ];

  const quickstart = `curl ${openaiBase || "https://your-gateway/v1"}/chat/completions \\
  -H "Authorization: Bearer $RELAYAB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "YOUR_MODEL_ID",
    "messages": [{ "role": "user", "content": "Hello" }]
  }'`;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-30 border-b border-border bg-background">
        <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between gap-4 px-5 sm:px-8">
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            {brand.appIconUrl ? (
              <img src={brand.appIconUrl} alt="" className="h-8 w-8 rounded object-contain" />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded bg-primary text-primary-foreground">
                <Server className="h-4 w-4" aria-hidden />
              </span>
            )}
            <span className="truncate font-serif text-xl font-medium tracking-tight">{brand.name}</span>
          </Link>
          <nav className="flex items-center gap-1 sm:gap-3">
            <Link
              href="/docs"
              className="hidden text-sm text-muted-foreground transition-colors hover:text-foreground sm:inline"
            >
              {t("welcome.readDocs")}
            </Link>
            <Link
              href={user ? consoleHref : "/login"}
              className="hidden text-sm text-muted-foreground transition-colors hover:text-foreground sm:inline"
            >
              {user ? t("welcome.enterConsole") : t("welcome.signIn")}
            </Link>
            <ThemeToggle />
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-5 sm:px-8">
        {/* 01 — editorial opening */}
        <section className="grid gap-12 py-16 sm:py-24 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-start">
          <div className="min-w-0">
            <p className="font-mono text-xs uppercase tracking-[0.16em] text-primary">
              {t("welcome.endpointLabel")} · {brand.name}
            </p>
            <h1 className="mt-5 max-w-3xl font-serif text-5xl font-medium leading-[0.98] tracking-tight text-foreground sm:text-7xl">
              {t("welcome.title")}
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              {brand.description || t("welcome.subtitle")}
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              {user ? (
                <Link href={consoleHref}>
                  <Button size="lg" className="w-full sm:w-auto">
                    <LayoutDashboard className="mr-2 h-4 w-4" aria-hidden />
                    {t("welcome.enterConsole")}
                  </Button>
                </Link>
              ) : (
                <Link href="/login">
                  <Button size="lg" className="w-full sm:w-auto">
                    {t("welcome.signIn")}
                  </Button>
                </Link>
              )}
              <Link href="/docs">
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
          </div>

          <div className="min-w-0 rounded-md border border-border bg-card p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
              <span className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
                POST /v1/chat/completions
              </span>
              <span className="rounded-sm bg-primary/10 px-1.5 py-0.5 font-mono text-xs text-primary">
                OpenAI · Anthropic · Gemini
              </span>
            </div>
            <pre className="mt-4 overflow-x-auto font-mono text-xs leading-relaxed text-foreground sm:text-[13px]">
              <code>{quickstart}</code>
            </pre>
            {openaiBase && (
              <div className="mt-5 border-t border-border pt-4">
                <CopyEndpoint
                  label={t("welcome.endpointLabel")}
                  value={openaiBase}
                  hint={t("welcome.endpointHint")}
                />
              </div>
            )}
          </div>
        </section>

        {/* 02 — how it works: open ledger columns, no cards */}
        <section className="border-t border-border py-14 sm:py-20" aria-labelledby="how-heading">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
            <div>
              <h2 id="how-heading" className="font-serif text-3xl font-medium sm:text-4xl">
                {t("welcome.how.title")}
              </h2>
            </div>
            <ol className="grid gap-8 sm:grid-cols-2 sm:gap-x-10 sm:gap-y-8">
              {steps.map((step) => (
                <li key={step.title} className="border-t border-border pt-4">
                  <h3 className="text-lg font-medium text-foreground">{step.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 03 — product capabilities as an editorial index */}
        <section className="border-t border-border py-14 sm:py-20">
          <div className="grid gap-x-12 gap-y-10 sm:grid-cols-2">
            {chapters.map((chapter, index) => (
              <article key={chapter.title} className="border-t border-border pt-4">
                <span className="font-mono text-xs text-primary">0{index + 1}</span>
                <h2 className="mt-2 font-serif text-2xl font-medium sm:text-3xl">{chapter.title}</h2>
                <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted-foreground sm:text-base">
                  {chapter.body}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* 04 — two audiences */}
        <section className="grid gap-10 border-t border-border py-14 sm:grid-cols-2 sm:gap-16 sm:py-20">
          <div>
            <h2 className="font-serif text-3xl font-medium">{t("welcome.users.title")}</h2>
            <ul className="mt-5 space-y-2.5 text-sm leading-relaxed text-muted-foreground sm:text-base">
              <li>{t("welcome.users.line1")}</li>
              <li>{t("welcome.users.line2")}</li>
              <li>{t("welcome.users.line3")}</li>
            </ul>
          </div>
          <div>
            <h2 className="font-serif text-3xl font-medium">{t("welcome.admins.title")}</h2>
            <ul className="mt-5 space-y-2.5 text-sm leading-relaxed text-muted-foreground sm:text-base">
              <li>{t("welcome.admins.line1")}</li>
              <li>{t("welcome.admins.line2")}</li>
              <li>{t("welcome.admins.line3")}</li>
            </ul>
          </div>
        </section>

        {/* 05 — closing action */}
        <section className="border-t border-border py-14 sm:py-20">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <div>
              <h2 className="max-w-xl font-serif text-3xl font-medium sm:text-4xl">
                {t("landing.start.title")}
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                {t("landing.start.body")}
              </p>
            </div>
            <Link href={user ? consoleHref : "/login"}>
              <Button size="lg">{user ? t("welcome.enterConsole") : t("welcome.signIn")}</Button>
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
