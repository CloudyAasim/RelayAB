"use client";

/**
 * Site-wide footer.
 *
 * - Shows the site's own introduction and support contact (系统设置 → 站点信息),
 *   so ordinary visitors and signed-in users can find them without opening the
 *   docs.
 * - Single source of truth for project license attribution.
 * - Includes the locale switcher so users can toggle zh-CN ⇄ en.
 * - Uses the design tokens so it follows light/dark mode.
 * - The GitHub link is opt-in via NEXT_PUBLIC_REPOSITORY_URL.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "@/components/i18n/I18nProvider";
import { LocaleSwitcher } from "@/components/i18n/LocaleSwitcher";
import { supportContactHref } from "@/lib/site-brand";

/**
 * Routes that own the full viewport (sidebar + header app shell).
 *
 * The footer is appended after the shell by the root layout, so on these
 * routes it stacked *below* a `min-h-screen` shell — making every dashboard
 * page overflow by exactly the footer's height. The app shell has its own
 * status line in the sidebar and the locale switcher now lives in the header,
 * so the footer is simply not part of it.
 */
const APP_ROUTE_PREFIXES = ["/dashboard", "/admin"];

export function Footer({
  siteName,
  siteDescription,
  supportContact,
}: {
  siteName?: string;
  siteDescription?: string;
  supportContact?: string;
} = {}) {
  const pathname = usePathname();
  const year = new Date().getFullYear();
  const repoUrl = process.env.NEXT_PUBLIC_REPOSITORY_URL?.trim();
  const t = useT();

  if (pathname && APP_ROUTE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return null;
  }

  const supportHref = supportContact ? supportContactHref(supportContact) : null;

  return (
    <footer className="mt-auto border-t border-border bg-background">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-5 text-xs text-muted-foreground sm:px-6 lg:px-8">
        {(siteDescription || supportContact) && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            {siteDescription ? (
              <p className="max-w-2xl leading-relaxed">{siteDescription}</p>
            ) : (
              <span />
            )}
            {supportContact ? (
              <p className="shrink-0">
                <span>{t("footer.support")}: </span>
                {supportHref ? (
                  <a
                    href={supportHref}
                    target={supportHref.startsWith("http") ? "_blank" : undefined}
                    rel={supportHref.startsWith("http") ? "noreferrer noopener" : undefined}
                    className="font-medium text-foreground underline-offset-2 hover:underline"
                  >
                    {supportContact}
                  </a>
                ) : (
                  <span className="text-foreground">{supportContact}</span>
                )}
              </p>
            ) : null}
          </div>
        )}
        <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
          <div>
            © {year} CloudyAasim ·{" "}
            <Link
              href="/license"
              className="font-medium text-foreground underline-offset-2 hover:underline"
            >
              {t("footer.releasedUnder")}
            </Link>
            {siteName ? <span className="ml-2">{siteName}</span> : null}
          </div>
          <div className="flex items-center gap-4">
            <LocaleSwitcher />
            {repoUrl ? (
              <a
                href={repoUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="font-medium text-foreground underline-offset-2 hover:underline"
              >
                {t("footer.sourceCode")} ↗
              </a>
            ) : null}
          </div>
        </div>
      </div>
    </footer>
  );
}
