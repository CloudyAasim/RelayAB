/**
 * The client-facing path of a request that reached a route handler.
 *
 * Every public surface is rewritten by `next.config.mjs` (`/v1/*` →
 * `/api/v1/*`, `/anthropic/*` → `/api/anthropic/*`), and whether `req.url`
 * shows the rewritten or the original path depends on where the request was
 * stopped. Both spellings must dispatch the same way, so the prefix is stripped
 * when it is there rather than assumed absent.
 *
 * Lives in its own module so `forward.ts` and `local.ts` can both read it
 * without importing each other.
 */
export function publicPathOf(req: Request): string {
  const { pathname } = new URL(req.url);
  return pathname.startsWith("/api/") ? pathname.slice(4) : pathname;
}

/** `publicPathOf` without a trailing slash, so `/v1/models/` matches `/v1/models`. */
export function normalizedPublicPathOf(req: Request): string {
  const path = publicPathOf(req).replace(/\/+$/, "");
  return path || "/";
}
