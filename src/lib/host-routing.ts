/**
 * src/lib/host-routing.ts
 *
 * Which surface a request may reach, decided by the host it arrived on.
 *
 * The deployment serves one Next.js build on two domains. That is fine until
 * the two are meant to be separate products: the API host must not open the
 * console, and the console host must not answer model calls. This module is the
 * single table both the middleware and the tests read, so the split cannot be
 * described one way in code and tested another.
 *
 * The public API paths are the ones `next.config.mjs` rewrites (`/v1`,
 * `/anthropic`, `/v1beta`); middleware runs before the rewrite, so those are
 * the spellings seen here. Everything else belongs to the console — including
 * its own `/api/*` routes, which exist to serve the panel and are not part of
 * the public API.
 */

export type Surface = "api" | "console" | "unknown";

/**
 * Paths that are the public API.
 *
 * The client-visible spellings are `/v1`, `/anthropic`, `/v1beta`, but Next
 * also answers the same handlers at their internal spelling (`/api/v1/...`,
 * `/api/anthropic/...`). Both are listed: blocking only the pretty form left
 * the console domain able to reach model calls through the internal one —
 * verified against the live deployment, not assumed.
 */
export const PUBLIC_API_PREFIXES = [
  "/v1",
  "/anthropic",
  "/v1beta",
  "/libretranslate",
  "/api/v1",
  "/api/anthropic",
  "/api/v1beta",
  "/api/libretranslate",
] as const;

/**
 * Paths both surfaces may serve: the build's own assets and the health probe.
 *
 * `/_next/static` and `/_next/image` only — not `/_next` as a whole, because
 * `/_next/data/<build>/...` carries page props and is the console's data, not
 * an asset.
 */
export const SHARED_PREFIXES = ["/_next/static", "/_next/image", "/healthz", "/favicon.ico"] as const;

function onBoundary(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isPublicApiPath(pathname: string): boolean {
  return PUBLIC_API_PREFIXES.some((prefix) => onBoundary(pathname, prefix));
}

export function isSharedPath(pathname: string): boolean {
  return SHARED_PREFIXES.some((prefix) => onBoundary(pathname, prefix));
}

/** A host as it is compared: lower-case, no port, no trailing DNS root dot. */
export function hostnameOf(host: string | null | undefined): string {
  const raw = (host ?? "").trim().toLowerCase();
  if (!raw) return "";
  const bracketed = raw.startsWith("[");
  const end = bracketed ? raw.indexOf("]") + 1 : raw.indexOf(":");
  const name = end > 0 ? raw.slice(0, end) : raw;
  return name.endsWith(".") ? name.slice(0, -1) : name;
}

/** The hostname of a configured base URL, or "" when it is not a URL. */
export function hostnameOfUrl(value: string | null | undefined): string {
  if (!value) return "";
  try {
    return hostnameOf(new URL(value).host);
  } catch {
    return "";
  }
}

export interface HostMap {
  apiHost: string;
  consoleHost: string;
  /**
   * Additional hostnames that belong to the API surface.
   *
   * A plan may bind its upstream to its own domain (`agent.example.com`), and
   * that domain answers model calls by design. Without this list the host gate
   * would refuse it before plan routing ever ran, so those hosts are declared
   * here (from RELAY_PLAN_HOSTS) and classified as API.
   */
  extraApiHosts?: readonly string[];
}

/** True when both surfaces are configured; otherwise the split is off. */
export function splitConfigured(map: HostMap): boolean {
  return map.apiHost.length > 0 && map.consoleHost.length > 0;
}

export function classifyHost(host: string | null | undefined, map: HostMap): Surface {
  const h = hostnameOf(host);
  if (!h) return "unknown";
  if (h === map.apiHost) return "api";
  if (h === map.consoleHost) return "console";
  if (map.extraApiHosts?.includes(h)) return "api";
  return "unknown";
}

/** Whether a surface may answer this path. */
export function pathAllowed(surface: Surface, pathname: string): boolean {
  if (isSharedPath(pathname)) return true;
  if (surface === "api") return isPublicApiPath(pathname);
  if (surface === "console") return !isPublicApiPath(pathname);
  // An unknown host is refused outright: the default server must not become a
  // third door into either surface.
  return false;
}

/**
 * The gate, applied to the path as written **and** as the router will decode it.
 *
 * Next matches routes on the percent-decoded path, so `/api/%76%31/models`
 * reaches the same handler as `/api/v1/models`. Checking only the raw spelling
 * let the console domain through that exact request — found by review, not by
 * the tests, which called `pathAllowed` directly and never saw a round trip.
 *
 * The two surfaces combine the checks differently, because a false positive and
 * a false negative are not equally bad:
 *   - console: must be allowed under **both** spellings (a decoded API path
 *     must not slip through in encoded form);
 *   - api: allowed if **either** spelling is API traffic (an encoded API path
 *     is still the API).
 */
export function pathAllowedOn(surface: Surface, rawPath: string, decodedPath: string): boolean {
  if (surface !== "console") {
    return pathAllowed(surface, rawPath) || pathAllowed(surface, decodedPath);
  }
  return pathAllowed(surface, rawPath) && pathAllowed(surface, decodedPath);
}
