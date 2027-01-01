import { describe, it, expect } from "vitest";
import {
  USAGE_VIEW_KEYS,
  isUsageViewPrefetch,
  usageViewCookieForRequest,
  usageViewCookieName,
  usageViewFromParams,
  usageViewReplaySearch,
  usageViewResetSearch,
} from "@/lib/usage/view-prefs";

describe("usage view prefs", () => {
  it("maps the admin usage path to its cookie", () => {
    expect(usageViewCookieName("/admin/usage")).toBe("relay_usage_view_admin");
  });

  it("remembers the canonical dashboard usage route and keeps legacy tab support", () => {
    expect(usageViewCookieName("/dashboard/usage")).toBe("relay_usage_view_user");
    expect(
      usageViewCookieName("/dashboard", new URLSearchParams("tab=usage")),
    ).toBe("relay_usage_view_user");
    expect(usageViewCookieName("/dashboard")).toBeNull();
    expect(
      usageViewCookieName("/dashboard", new URLSearchParams("tab=key")),
    ).toBeNull();
  });

  it("returns null for paths that are not usage screens", () => {
    expect(usageViewCookieName("/admin/users")).toBeNull();
    expect(usageViewCookieName("/dashboard/keys")).toBeNull();
    expect(usageViewCookieName("/dashboard/usage/extra")).toBeNull();
  });

  it("keeps only the view params (ignoring _rsc and unknown keys)", () => {
    const params = new URLSearchParams(
      "range=30d&metric=tokens&_rsc=abc&group=model&foo=bar",
    );
    expect(usageViewFromParams(params)).toBe("range=30d&metric=tokens&group=model");
  });

  it("returns null when no view params are present", () => {
    expect(usageViewFromParams(new URLSearchParams("_rsc=abc"))).toBeNull();
    expect(usageViewFromParams(new URLSearchParams(""))).toBeNull();
  });

  it("drops empty values", () => {
    expect(usageViewFromParams(new URLSearchParams("range=&metric=credits"))).toBe(
      "metric=credits",
    );
  });

  it("re-filters a stored cookie value so junk cannot be replayed", () => {
    const stored = "range=7d&evil=drop-table&scope=all";
    expect(usageViewFromParams(new URLSearchParams(stored))).toBe(
      "range=7d&scope=all",
    );
  });

  it("persists exactly the documented keys, in order", () => {
    expect([...USAGE_VIEW_KEYS]).toEqual([
      "range",
      "scope",
      "keyId",
      "model",
      "metric",
      "group",
    ]);
  });

  it("uses the canonical usage route while keeping legacy reset and replay working", () => {
    expect(
      usageViewResetSearch("/dashboard/usage", new URLSearchParams("reset=1")),
    ).toBe("");
    expect(
      usageViewResetSearch("/dashboard", new URLSearchParams("tab=usage&reset=1")),
    ).toBe("?tab=usage");
    expect(
      usageViewResetSearch("/dashboard", new URLSearchParams("tab=key&reset=1")),
    ).toBe("");
    expect(
      usageViewResetSearch("/admin/usage", new URLSearchParams("reset=1")),
    ).toBe("");

    expect(
      usageViewReplaySearch(
        new URLSearchParams(""),
        "range=30d&scope=key&metric=tokens&evil=drop",
      ),
    ).toBe("?range=30d&scope=key&metric=tokens");
    expect(
      usageViewReplaySearch(
        new URLSearchParams("range=7d&_rsc=abc"),
        "range=30d&group=model",
      ),
    ).toBe("?range=30d&_rsc=abc&group=model");
    expect(
      usageViewReplaySearch(
        new URLSearchParams("tab=usage"),
        "range=30d",
      ),
    ).toBe("?tab=usage&range=30d");
    expect(usageViewReplaySearch(new URLSearchParams(""), null)).toBeNull();
  });

  it("does not let prefetch requests write, replay or reset the stored view", () => {
    const params = new URLSearchParams("tab=usage");
    const normal = new Headers();
    expect(usageViewCookieForRequest("GET", "/dashboard/usage", new URLSearchParams(), normal)).toBe(
      "relay_usage_view_user",
    );
    expect(usageViewCookieForRequest("GET", "/dashboard", params, normal)).toBe(
      "relay_usage_view_user",
    );
    expect(usageViewCookieForRequest("GET", "/admin/usage", new URLSearchParams(), normal)).toBe(
      "relay_usage_view_admin",
    );
    const prefetchHeaders: Array<Record<string, string>> = [
      { "next-router-prefetch": "1" },
      { "x-middleware-prefetch": "1" },
      { purpose: "prefetch" },
      { "sec-purpose": "prefetch;prerender" },
    ];
    for (const header of prefetchHeaders) {
      const headers = new Headers(header);
      expect(isUsageViewPrefetch(headers), JSON.stringify(header)).toBe(true);
      expect(
        usageViewCookieForRequest("GET", "/dashboard/usage", new URLSearchParams(), headers),
        JSON.stringify(header),
      ).toBeNull();
      expect(
        usageViewCookieForRequest("GET", "/admin/usage", new URLSearchParams(), headers),
        JSON.stringify(header),
      ).toBeNull();
    }
    expect(isUsageViewPrefetch(new Headers({ "next-router-prefetch": "0" }))).toBe(false);
    expect(usageViewCookieForRequest("POST", "/dashboard/usage", new URLSearchParams(), normal)).toBeNull();
  });
});
