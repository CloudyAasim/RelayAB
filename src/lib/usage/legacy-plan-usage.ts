/**
 * src/lib/usage/legacy-plan-usage.ts
 *
 * The retired `/admin/plan-usage` screen. Plan usage is a scope of
 * `/admin/usage` now — same range picker, same chart, same breakdown, one
 * ledger switch instead of a second page that would drift from the first.
 *
 * The redirect runs in middleware, not in a page: the console streams (the
 * `(admin)` layout renders a shell before the page resolves), and once the
 * response has started a `redirect()` from the page body can no longer set a
 * status. Visitors got a `200` with a client-side hop, which bookmarks,
 * crawlers and non-JS clients do not follow.
 */

export const LEGACY_PLAN_USAGE_PATH = "/admin/plan-usage";
export const PLAN_USAGE_PATH = "/admin/usage";

/**
 * Query string (with the leading `?`) that the legacy route forwards to, or
 * `null` when the path is not the retired one.
 *
 * Every parameter the reader supplied is kept — range, group and anything
 * added later — because the old page forwarded its whole query string.
 * `metric=credits` is rewritten rather than dropped: credits do not exist on
 * the plan ledger, and letting it through would leave the merged screen to
 * silently clamp the tab while the URL claimed otherwise. `billing` and
 * `scope` are the two parameters this route owns: it always lands on the plan
 * ledger with the scope wide open (the page's default), because the retired
 * page had no narrower view to forward.
 */
export function planUsageRedirectSearch(
  pathname: string,
  searchParams: URLSearchParams,
): string | null {
  // Next keeps a trailing slash in `pathname`; `/admin/plan-usage/` is the same
  // retired screen to every reader.
  if (pathname !== LEGACY_PLAN_USAGE_PATH && pathname !== `${LEGACY_PLAN_USAGE_PATH}/`) {
    return null;
  }

  const query = new URLSearchParams();
  for (const [key, value] of searchParams) {
    // The ledger and the scope are what this route sets; anything else belongs
    // to the reader. `keyId`/`model` without a scope would only be dead weight.
    if (key === "scope" || key === "billing" || key === "keyId" || key === "model") {
      continue;
    }
    if (!value) continue;
    if (key === "metric" && value === "credits") {
      query.set(key, "tokens");
      continue;
    }
    query.set(key, value);
  }

  query.set("billing", "plan");
  return `?${query.toString()}`;
}
