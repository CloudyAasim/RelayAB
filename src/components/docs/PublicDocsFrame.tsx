import { getT } from "@/lib/i18n/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getSettings } from "@/lib/db/settings";
import { brandFromSettings } from "@/lib/site";
import { ThemeToggle } from "@/components/layouts";
import { IntegrationDocs } from "./IntegrationDocs";
import { buildModelCatalog } from "@/lib/docs/catalog";
import { resolvePublicUrl } from "@/lib/public-url";
import { ModelCatalogPanel } from "./ModelCatalogPanel";
import { listActiveAnnouncements, toPublicAnnouncement } from "@/lib/db/announcements";

/**
 * Public (no-login) docs frame: brand header + the whole docs body.
 *
 * The catalogue is decided here rather than at each of the two call sites. It
 * used to hang off the index page alone, so it was on screen until the first
 * chapter switch and gone after it — the same "it disappeared" the chapters
 * had. One place decides, and every route gets the same answer.
 */
export async function PublicDocsFrame({
  basePath,
  section,
  initialPage = null,
}: {
  basePath: string;
  section: string;
  /** Which page of the parameters guide a deep link names, if any. */
  initialPage?: string | null;
}) {
  const { t } = await getT();
  const user = await getCurrentUser().catch(() => null);
  // Read here rather than at each call site: the operator's chapter has to be
  // known before the outline is built.
  const settings = await getSettings();
  const { docPages, publicCatalog } = settings;
  const brand = brandFromSettings(settings);

  // A relay that publishes its catalogue is normal and the public docs are
  // where someone evaluating it looks first, but a private self-hosted relay
  // may not want its vendor list readable by anyone. That call is the
  // operator's, so it is a setting rather than a default.
  const catalogue = publicCatalog ? <PublicCatalogue /> : null;

  return (
    // The root layout already owns `min-h-screen` and appends the site footer
    // after this subtree. A nested `min-h-screen` here would force a full
    // viewport of docs *plus* the footer, so short pages always scrolled.
    <div className="flex flex-1 flex-col bg-background">
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-background/80 px-4 backdrop-blur lg:px-6">
        <a href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          {brand.appIconUrl ? (
            <img src={brand.appIconUrl} alt="" className="h-7 w-7 rounded-md object-contain" />
          ) : (
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <svg
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.75}
                  d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2"
                />
              </svg>
            </span>
          )}
          {brand.name}
        </a>
        <div className="flex items-center gap-2">
          {user ? (
            <a
              href={user.role === "admin" ? "/admin" : "/dashboard"}
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              {t("nav.dashboard")} →
            </a>
          ) : (
            <a
              href="/login"
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              {t("welcome.signIn")}
            </a>
          )}
          <ThemeToggle />
        </div>
      </header>

      <main className="flex-1 px-4 pb-8 pt-3 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-5xl">
          <h1 className="text-2xl font-semibold tracking-tight">{t("docs.title")}</h1>
          {brand.description ? (
            <p className="mt-1 text-sm text-muted-foreground">{brand.description}</p>
          ) : null}
          <div className="mt-2.5">
            <IntegrationDocs
              basePath={basePath}
              section={section}
              initialPage={initialPage}
              docPages={docPages}
              catalogue={catalogue}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

/**
 * The catalogue, read live. Its own component so the frame stays cheap.
 *
 * The notice is fetched here because this page has no shell to carry it: an
 * anonymous visitor gets no banner (there is no account to hang one off), so the
 * newest active announcement rides on the catalogue instead. A signed-in reader
 * sees the same row in the banner — one surface, not two, which is why
 * `UserDocsScreen` passes no notice at all.
 */
async function PublicCatalogue() {
  const [{ models, providers, site }, publicUrl, active] = await Promise.all([
    buildModelCatalog(),
    resolvePublicUrl(),
    listActiveAnnouncements(),
  ]);
  return (
    <ModelCatalogPanel
      models={models}
      providers={providers}
      site={site}
      publicUrl={publicUrl}
      announcement={active.length ? toPublicAnnouncement(active[0]) : null}
    />
  );
}
