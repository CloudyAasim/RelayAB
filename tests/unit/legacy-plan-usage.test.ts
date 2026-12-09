import { describe, it, expect } from "vitest";
import { planUsageRedirectSearch } from "@/lib/usage/legacy-plan-usage";

const qs = (raw = "") => new URLSearchParams(raw);

describe("planUsageRedirectSearch", () => {
  it("returns null for every other path", () => {
    expect(planUsageRedirectSearch("/admin/usage", qs("scope=plan"))).toBeNull();
    expect(planUsageRedirectSearch("/admin/plans", qs())).toBeNull();
    expect(planUsageRedirectSearch("/admin/plan-usage-extra", qs())).toBeNull();
    expect(planUsageRedirectSearch("/admin/plan-usage/x", qs())).toBeNull();
    expect(planUsageRedirectSearch("/", qs())).toBeNull();
  });

  it("forwards the bare path to the plan ledger", () => {
    expect(planUsageRedirectSearch("/admin/plan-usage", qs())).toBe("?billing=plan");
  });

  it("treats a trailing slash as the same retired screen", () => {
    expect(planUsageRedirectSearch("/admin/plan-usage/", qs())).toBe("?billing=plan");
  });

  // The old page forwarded its whole query string; the merged screen has to
  // open on exactly the view the bookmark describes.
  it("keeps the reader's parameters", () => {
    expect(
      planUsageRedirectSearch("/admin/plan-usage", qs("range=30d&group=model")),
    ).toBe("?range=30d&group=model&billing=plan");
  });

  // Credits do not exist on the plan ledger. Passing it through would leave the
  // URL claiming a tab the page silently clamps away.
  it("rewrites metric=credits to tokens", () => {
    expect(
      planUsageRedirectSearch("/admin/plan-usage", qs("range=7d&metric=credits")),
    ).toBe("?range=7d&metric=tokens&billing=plan");
  });

  it("keeps a metric the plan ledger does have", () => {
    expect(
      planUsageRedirectSearch("/admin/plan-usage", qs("metric=images")),
    ).toBe("?metric=images&billing=plan");
  });

  // The destination is the plan ledger by definition; a stale link carrying
  // the other ledger, or a scope it never had, must not undo that.
  it("overrides a supplied ledger and scope", () => {
    expect(
      planUsageRedirectSearch("/admin/plan-usage", qs("scope=key&keyId=k1")),
    ).toBe("?billing=plan");
    expect(
      planUsageRedirectSearch("/admin/plan-usage", qs("billing=usage&scope=model&model=m1")),
    ).toBe("?billing=plan");
  });

  it("drops empty values instead of emitting `key=`", () => {
    expect(
      planUsageRedirectSearch("/admin/plan-usage", qs("range=&metric=&group=model")),
    ).toBe("?group=model&billing=plan");
  });
});
