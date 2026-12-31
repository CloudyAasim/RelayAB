import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { resolvePublicUrl } from "@/lib/public-url";
import { getSiteBrand } from "@/lib/site";
import { Button } from "@/components/ui/Button";
import { ThemeToggle } from "@/components/layouts/ThemeToggle";
import {
  ArrowRight,
  BookOpen,
  Braces,
  KeyRound,
  LayoutDashboard,
  ListTree,
  Server,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { ProtocolTerminal } from "./ProtocolTerminal";

export async function generateMetadata() {
  const brand = await getSiteBrand();
  return {
    title: { absolute: brand.name },
    alternates: { canonical: "/" },
  };
}

export const dynamic = "force-dynamic";

const PROTOCOL_ROWS = [
  { name: "OpenAI", endpoint: "/v1/chat/completions", auth: "Authorization: Bearer" },
  { name: "Anthropic", endpoint: "/anthropic/v1/messages", auth: "x-api-key" },
  { name: "Gemini", endpoint: "/v1beta/models/{model}:generateContent", auth: "x-goog-api-key" },
];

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

  const facts = [
    { label: t("landing.fact.protocols"), value: t("landing.fact.protocolsValue") },
    { label: t("landing.fact.transport"), value: t("landing.fact.transportValue") },
    { label: t("landing.fact.storage"), value: t("landing.fact.storageValue") },
    { label: t("landing.fact.keys"), value: t("landing.fact.keysValue") },
  ];

  const flow = [
    { icon: KeyRound, title: t("welcome.how.step3.title"), body: t("welcome.how.step3.body") },
    { icon: ShieldCheck, title: t("welcome.how.step1.title"), body: t("welcome.how.step1.body") },
    { icon: ListTree, title: t("welcome.how.step2.title"), body: t("welcome.how.step2.body") },
    { icon: Braces, title: t("welcome.how.step4.title"), body: t("welcome.how.step4.body") },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-background">
        <div className="mx-auto flex h-14 w-full max-w-[1280px] items-center justify-between gap-4 px-5 sm:px-8">
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            {brand.appIconUrl ? (
              <img src={brand.appIconUrl} alt="" className="h-7 w-7 rounded-sm object-contain" />
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-sm bg-primary text-primary-foreground">
                <Server className="h-4 w-4" aria-hidden />
              </span>
            )}
            <span className="truncate text-sm font-semibold tracking-tight">{brand.name}</span>
          </Link>
          <nav className="flex items-center gap-2 sm:gap-4">
            <Link href="/docs" className="hidden items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground sm:inline-flex">
              <BookOpen className="h-4 w-4" aria-hidden />
              {t("welcome.readDocs")}
            </Link>
            <Link href={user ? consoleHref : "/login"} className="text-sm text-muted-foreground transition-colors hover:text-foreground">
              {user ? t("welcome.enterConsole") : t("welcome.signIn")}
            </Link>
            <ThemeToggle />
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1280px] flex-1 px-5 sm:px-8">
        <section className="grid gap-10 py-14 sm:py-20 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-center lg:gap-14">
          <div className="min-w-0">
            <h1 className="max-w-xl text-3xl font-semibold leading-[1.1] tracking-[-0.02em] [text-wrap:balance] sm:text-4xl">
              {t("welcome.title")}
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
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
                    <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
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

          <ProtocolTerminal origin={origin} openaiBase={openaiBase} />
        </section>

        <section aria-label={t("landing.matrix.title")} className="grid border-y border-border sm:grid-cols-2 lg:grid-cols-4">
          {facts.map((fact, index) => (
            <div
              key={fact.label}
              className={`px-1 py-4 sm:px-4 ${index > 0 ? "border-t border-border sm:border-t-0 sm:border-l" : ""} ${index === 2 ? "sm:border-t lg:border-t-0" : ""}`}
            >
              <p className="text-xs text-muted-foreground">{fact.label}</p>
              <p className="mt-1 font-mono text-xs text-foreground sm:text-sm">{fact.value}</p>
            </div>
          ))}
        </section>

        <section className="py-16 sm:py-20">
          <div className="grid gap-10 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)]">
            <div>
              <h2 className="text-2xl font-semibold tracking-[-0.01em] sm:text-3xl">{t("landing.flow.title")}</h2>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
                {t("landing.flow.body")}
              </p>
            </div>
            <ol className="grid gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-2">
              {flow.map((step, index) => {
                const Icon = step.icon;
                return (
                  <li key={step.title} className="bg-card p-5">
                    <div className="flex items-center gap-2 font-mono text-xs text-primary">
                      <Icon className="h-4 w-4" aria-hidden />
                      <span>0{index + 1}</span>
                    </div>
                    <h3 className="mt-3 text-base font-semibold">{step.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        <section className="border-t border-border py-16 sm:py-20">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
            <div>
              <h2 className="text-2xl font-semibold tracking-[-0.01em] sm:text-3xl">{t("landing.matrix.title")}</h2>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
                {t("landing.matrix.body")}
              </p>
            </div>
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Protocol</th>
                    <th className="px-4 py-2.5 font-medium">Endpoint</th>
                    <th className="px-4 py-2.5 font-medium">Auth</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {PROTOCOL_ROWS.map((row) => (
                    <tr key={row.name}>
                      <td className="whitespace-nowrap px-4 py-3 font-medium">{row.name}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-muted-foreground">{row.endpoint}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-muted-foreground">{row.auth}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="grid gap-10 border-t border-border py-16 sm:grid-cols-2 sm:gap-14 sm:py-20">
          <div>
            <Users className="h-5 w-5 text-primary" aria-hidden />
            <h2 className="mt-4 text-2xl font-semibold tracking-[-0.02em]">{t("welcome.users.title")}</h2>
            <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-muted-foreground">
              <li>{t("welcome.users.line1")}</li>
              <li>{t("welcome.users.line2")}</li>
              <li>{t("welcome.users.line3")}</li>
            </ul>
          </div>
          <div>
            <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />
            <h2 className="mt-4 text-2xl font-semibold tracking-[-0.02em]">{t("landing.control.title")}</h2>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">{t("landing.control.body")}</p>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t("welcome.admins.line1")}。{t("welcome.admins.line3")}。</p>
          </div>
        </section>

        <section className="grid gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-2">
          <article className="bg-card p-6 sm:p-8">
            <Sparkles className="h-5 w-5 text-primary" aria-hidden />
            <h2 className="mt-4 text-xl font-semibold">{t("landing.assistant.title")}</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t("landing.assistant.body")}</p>
          </article>
          <article className="bg-card p-6 sm:p-8">
            <BookOpen className="h-5 w-5 text-primary" aria-hidden />
            <h2 className="mt-4 text-xl font-semibold">{t("landing.docs.title")}</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t("landing.docs.body")}</p>
            <Link href="/docs" className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
              {t("welcome.readDocs")}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </article>
        </section>

        <section className="my-16 flex flex-col justify-between gap-6 rounded-md border border-primary/30 bg-primary/[0.06] p-6 sm:my-20 sm:flex-row sm:items-center sm:p-8">
          <div>
            <h2 className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">{t("landing.cta.title")}</h2>
            <p className="mt-2 max-w-xl text-sm text-muted-foreground">{t("landing.cta.body")}</p>
          </div>
          <Link href={user ? consoleHref : "/login"} className="shrink-0">
            <Button size="lg">{user ? t("welcome.enterConsole") : t("welcome.signIn")}</Button>
          </Link>
        </section>
      </main>
    </div>
  );
}
