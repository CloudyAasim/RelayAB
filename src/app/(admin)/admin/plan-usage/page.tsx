/**
 * Admin → plan usage, retired.
 *
 * Plan usage is a scope of `/admin/usage` now — same range picker, same chart,
 * same breakdown, one ledger switch instead of a second page that would drift
 * from the first. This route stays only because links to it (plans list, docs,
 * bookmarks) still exist; it forwards to the merged screen with every query
 * parameter intact.
 *
 * `metric=credits` is rewritten rather than dropped: credits are meaningless on
 * this ledger, and letting it through would leave the merged page to silently
 * clamp the tab while the URL claimed otherwise.
 */
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

const TARGET = "/admin/usage";

interface PlanUsageRedirectProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdminPlanUsageRedirect({
  searchParams,
}: PlanUsageRedirectProps) {
  const sp = await searchParams;
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(sp)) {
    // The scope is what this route sets; anything else belongs to the reader.
    if (key === "scope" || value === undefined) continue;
    const single = Array.isArray(value) ? value[0] : value;
    if (!single) continue;
    if (key === "metric" && single === "credits") {
      query.set(key, "tokens");
      continue;
    }
    query.set(key, single);
  }

  query.set("scope", "plan");
  redirect(`${TARGET}?${query.toString()}`);
}
