/**
 * Server-side reader for the site's identity.
 *
 * Every brand surface — `<title>`, the sidebar, the landing page, the login
 * page, the docs frame, the footer — reads through here, so a site name or
 * icon saved once in 系统设置 → 站点信息 reaches all of them together.
 */
import { getSettings, type AppSettings, type SiteIcon } from "@/lib/db/settings";
import {
  DEFAULT_SITE_NAME,
  siteIconUrl,
  type SiteBrand,
  type SiteFavicon,
} from "./site-brand";

/** The configured name, falling back to the legacy env var and then the default. */
export function siteNameFromSettings(settings: Pick<AppSettings, "siteName">): string {
  return (
    settings.siteName?.trim() ||
    process.env.RELAY_SITE_NAME?.trim() ||
    DEFAULT_SITE_NAME
  );
}

/** Icons in priority order; equal priorities keep their stored order. */
export function sortSiteIcons(icons: readonly SiteIcon[]): SiteIcon[] {
  return [...icons].sort((a, b) => a.priority - b.priority);
}

/** Build the client-safe brand object from stored settings. */
export function brandFromSettings(settings: AppSettings): SiteBrand {
  const icons = sortSiteIcons(settings.siteIcons ?? []);
  const app = icons.find((icon) => icon.kind === "app");
  const favicons: SiteFavicon[] = icons
    .filter((icon) => icon.kind === "favicon")
    .map((icon) => ({
      id: icon.id,
      url: siteIconUrl(icon.id),
      type: icon.type,
      ...(icon.sizes ? { sizes: icon.sizes } : {}),
    }));
  return {
    name: siteNameFromSettings(settings),
    description: settings.siteDescription?.trim() || "",
    supportContact: settings.supportContact?.trim() || "",
    appIconUrl: app ? siteIconUrl(app.id) : null,
    favicons,
  };
}

/** Read the brand from the database; a storage failure falls back to defaults. */
export async function getSiteBrand(): Promise<SiteBrand> {
  try {
    return brandFromSettings(await getSettings());
  } catch {
    return brandFromSettings({});
  }
}
