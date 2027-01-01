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
 * Destination for an old /dashboard?tab=... bookmark, preserving every other
 * query parameter (including repeated values). A bare /dashboard is the panel,
 * not a redirect.
 */
export function legacyDashboardDestination(
  searchParams: Record<string, string | string[] | undefined>,
): string | null {
  const rawTab = searchParams.tab;
  const tab = Array.isArray(rawTab) ? rawTab[0] : rawTab;
  if (tab !== "usage" && tab !== "key") return null;

  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (key === "tab") continue;
    if (typeof value === "string") query.set(key, value);
    else if (Array.isArray(value)) for (const item of value) query.append(key, item);
  }
  const serialized = query.toString();
  const path = tab === "usage" ? "/dashboard/usage" : "/dashboard/keys";
  return `${path}${serialized ? `?${serialized}` : ""}`;
}

/**
 * Cookie name for a usage-screen path, or null when the path is not one.
 *
 * The canonical user view is `/dashboard/usage`. The old
 * `/dashboard?tab=usage` URL stays recognized while the compatibility redirect
 * runs, so an old bookmark still receives its saved filters. Bare `/dashboard`
 * and `?tab=key` remain side-effect free.
 */
export function usageViewCookieName(
  pathname: string,
  searchParams?: URLSearchParams,
): string | null {
  if (pathname === "/admin/usage") return "relay_usage_view_admin";
  if (pathname === "/dashboard/usage") return "relay_usage_view_user";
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

/** Reset clears the view; the canonical usage path stays clean. */
export function usageViewResetSearch(
  pathname: string,
  searchParams: URLSearchParams,
): string {
  return pathname === "/dashboard" && searchParams.get("tab") === "usage"
    ? "?tab=usage"
    : "";
}

/**
 * Replay a saved view without dropping unrelated current context.
 *
 * On the canonical `/dashboard/usage` route the query is rebuilt from the
 * sanitized stored view. The old `/dashboard?tab=usage` bookmark keeps its
 * legacy tab while it is redirected, and stored view values win over stale
 * ones in both cases.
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
