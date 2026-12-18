/**
 * The site's identity, in a shape both server and client components can hold.
 *
 * Pure on purpose: this module has no database or `next/headers` import, so a
 * client component can take a `SiteBrand` prop without dragging `node:sqlite`
 * into the browser bundle. The server-side reader lives in `lib/site.ts`.
 */
export const DEFAULT_SITE_NAME = "RelayAB";

export interface SiteFavicon {
  id: string;
  url: string;
  type: string;
  sizes?: string;
}

export interface SiteBrand {
  /** Configured site name, or the default when none is set. */
  name: string;
  /** One-line introduction; empty when the operator has not written one. */
  description: string;
  /** Where users report problems; empty when unset. */
  supportContact: string;
  /** The chosen app icon's URL, or null to use the built-in mark. */
  appIconUrl: string | null;
  /** Tab icons in priority order; empty keeps the bundled defaults. */
  favicons: SiteFavicon[];
}

/** Public URL an uploaded icon is served from. */
export function siteIconUrl(id: string): string {
  return `/api/site-icons/${encodeURIComponent(id)}`;
}

/**
 * Turn the free-text support contact into a link when it can be one.
 *
 * Operators write a URL, an e-mail address, or a group number/name; only the
 * first two have an href. The plain text is still shown for the rest.
 */
export function supportContactHref(contact: string): string | null {
  const value = contact.trim();
  if (!value) return null;
  if (/^(https?:\/\/|mailto:)/i.test(value)) return value;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`;
  return null;
}
