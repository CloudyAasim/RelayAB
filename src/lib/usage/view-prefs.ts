/**
 * src/lib/usage/view-prefs.ts
 *
 * The usage screens are driven entirely by query params (range / scope /
 * metric / group / the selected key or model). Users expect the screen to open
 * on whatever they looked at last, so middleware stores the active params in a
 * cookie and replays them when the URL has none.
 *
 * Only the keys below are persisted, and stored values are re-filtered before
 * replay, so a crafted cookie cannot smuggle arbitrary query params back in.
 */

/** Query params that make up a usage view. Order is irrelevant. */
export const USAGE_VIEW_KEYS = [
  "range",
  "scope",
  "keyId",
  "model",
  "metric",
  "group",
] as const;

/**
 * Cookie name for a usage-screen path, or null when the path is not one.
 *
 * The user view shares `/dashboard` with the key list. Bare `/dashboard` (or
 * `?tab=key`) must keep opening on its own defaults, so only the explicit
 * `?tab=usage` view remembers filters. The dashboard tab navigation keeps those
 * filters around while moving through keys and back.
 */
export function usageViewCookieName(
  pathname: string,
  searchParams?: URLSearchParams,
): string | null {
  if (pathname === "/admin/usage") return "relay_usage_view_admin";
  if (pathname === "/dashboard" && searchParams?.get("tab") === "usage") {
    return "relay_usage_view_user";
  }
  return null;
}

/** Prefetch requests must never write, replay or delete a remembered view. */
export function isUsageViewPrefetch(headers: {
  get(name: string): string | null;
}): boolean {
  const routerPrefetch = headers.get("next-router-prefetch");
  if (routerPrefetch && routerPrefetch !== "0") return true;
  const middlewarePrefetch = headers.get("x-middleware-prefetch");
  if (middlewarePrefetch && middlewarePrefetch !== "0") return true;
  const purpose = `${headers.get("purpose") ?? ""} ${headers.get("sec-purpose") ?? ""}`;
  return /\bprefetch\b/i.test(purpose);
}

/**
 * Resolve the cookie this request may touch. Only a real GET navigation can
 * persist/replay/reset a view; prefetch and non-GET requests are side-effect-free.
 */
export function usageViewCookieForRequest(
  method: string,
  pathname: string,
  searchParams: URLSearchParams,
  headers: { get(name: string): string | null },
): string | null {
  if (method.toUpperCase() !== "GET" || isUsageViewPrefetch(headers)) return null;
  return usageViewCookieName(pathname, searchParams);
}

/**
 * Serialize the persistable subset of `searchParams` to a query string, or
 * `null` when none of the view keys are present.
 */
export function usageViewFromParams(searchParams: URLSearchParams): string | null {
  const keep = new URLSearchParams();
  for (const key of USAGE_VIEW_KEYS) {
    const value = searchParams.get(key);
    if (value) keep.set(key, value);
  }
  const serialized = keep.toString();
  return serialized || null;
}

/** Reset clears the view but keeps the dashboard on its usage tab. */
export function usageViewResetSearch(
  pathname: string,
  searchParams: URLSearchParams,
): string {
  return pathname === "/dashboard" && searchParams.get("tab") === "usage"
    ? "?tab=usage"
    : "";
}

/**
 * Replay a saved view without dropping the context that selected it.
 *
 * On `/dashboard?tab=usage`, replacing the whole search string would send the
 * reader back to the key tab. Merge the sanitized replay into the current query
 * so `tab=usage` survives, while the stored view still wins over stale values.
 */
export function usageViewReplaySearch(
  current: URLSearchParams,
  stored: string | null,
): string | null {
  if (!stored) return null;
  const replay = usageViewFromParams(new URLSearchParams(stored));
  if (!replay) return null;
  const merged = new URLSearchParams(current);
  for (const [key, value] of new URLSearchParams(replay)) merged.set(key, value);
  return `?${merged.toString()}`;
}
