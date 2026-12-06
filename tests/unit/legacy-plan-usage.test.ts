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

  it("forwards the bare path to the plan scope", () => {
    expect(planUsageRedirectSearch("/admin/plan-usage", qs())).toBe("?scope=plan");
  });

  it("treats a trailing slash as the same retired screen", () => {
    expect(planUsageRedirectSearch("/admin/plan-usage/", qs())).toBe("?scope=plan");
  });

  // The old page forwarded its whole query string; the merged screen has to
  // open on exactly the view the bookmark describes.
  it("keeps the reader's parameters", () => {
    expect(
      planUsageRedirectSearch("/admin/plan-usage", qs("range=30d&group=model")),
    ).toBe("?range=30d&group=model&scope=plan");
  });

  // Credits do not exist on the plan ledger. Passing it through would leave the
  // URL claiming a tab the page silently clamps away.
  it("rewrites metric=credits to tokens", () => {
    expect(
      planUsageRedirectSearch("/admin/plan-usage", qs("range=7d&metric=credits")),
    ).toBe("?range=7d&metric=tokens&scope=plan");
  });

  it("keeps a metric the plan ledger does have", () => {
    expect(
      planUsageRedirectSearch("/admin/plan-usage", qs("metric=images")),
    ).toBe("?metric=images&scope=plan");
  });

  // The destination is the plan scope by definition; a stale link carrying
  // `scope=all` must not undo that.
  it("overrides a supplied scope", () => {
    expect(
      planUsageRedirectSearch("/admin/plan-usage", qs("scope=key&keyId=k1")),
    ).toBe("?keyId=k1&scope=plan");
  });

  it("drops empty values instead of emitting `key=`", () => {
    expect(
      planUsageRedirectSearch("/admin/plan-usage", qs("range=&metric=&group=model")),
    ).toBe("?group=model&scope=plan");
  });
});
