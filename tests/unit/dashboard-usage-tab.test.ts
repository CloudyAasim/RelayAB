/**
 * Regression guards for the URL-tabbed dashboard.
 *
 * Usage filters are route links/GET forms, so every one of them must carry
 * `tab=usage`. Middleware must keep that tab while resetting or replaying a
 * remembered view, and the retired /dashboard/usage route must land on the
 * usage tab rather than back on keys.
 */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { UsageScopePicker } from "@/components/usage/UsageScopePicker";
import { UsageRangePicker } from "@/components/usage/UsageRangePicker";
import { UsageViewTabs } from "@/components/usage/UsageViewTabs";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");

const DASHBOARD = read("src", "app", "(user)", "dashboard", "page.tsx");
const OLD_USAGE_PAGE = read("src", "app", "(user)", "dashboard", "usage", "page.tsx");
const USAGE_CONTROLS = read("src", "components", "usage", "UsageFilterControls.tsx");
const MIDDLEWARE = read("src", "middleware.ts");
const NEXT_CONFIG = read("next.config.mjs");

const params = {
  tab: "usage",
  range: "30d",
  metric: "tokens",
  group: "model",
  scope: "key",
  keyId: "k1",
};

function markup(element: React.ReactElement): string {
  return renderToStaticMarkup(element);
}

describe("usage filters preserve the dashboard usage tab", () => {
  it("keeps tab=usage in picker links and their GET forms", () => {
    const scope = markup(
      h(UsageScopePicker, {
        basePath: "/dashboard",
        params,
        scope: "key",
        keyId: "k1",
        keys: [{ value: "k1", label: "Key 1" }],
        models: [{ value: "m1", label: "Model 1" }],
        labels: {
          scope: "Scope",
          all: "All",
          key: "Key",
          model: "Model",
          keyPlaceholder: "Choose key",
          modelPlaceholder: "Choose model",
          apply: "Apply",
        },
      }),
    );
    expect(scope).toContain("href=\"/dashboard?tab=usage&amp;");
    expect(scope).toMatch(/<input[^>]*name="tab"[^>]*value="usage"/);

    const range = markup(
      h(UsageRangePicker, {
        basePath: "/dashboard",
        params,
        active: "30d",
        labels: {
          label: "Range",
          today: "Today",
          d7: "7 days",
          d30: "30 days",
          d90: "90 days",
          all: "All",
          custom: "Custom",
          from: "From",
          to: "To",
          apply: "Apply",
        },
      }),
    );
    expect(range).toContain("href=\"/dashboard?tab=usage&amp;");
    expect(range).toMatch(/<input[^>]*name="tab"[^>]*value="usage"/);
  });

  it("keeps tab=usage in metric and group view tabs", () => {
    const html = markup(
      h(UsageViewTabs, {
        basePath: "/dashboard",
        params,
        param: "group",
        active: "model",
        label: "Group",
        options: [
          { value: "key", label: "Key" },
          { value: "model", label: "Model" },
        ],
      }),
    );
    expect(html).toContain("href=\"/dashboard?tab=usage&amp;");
    expect(html).toContain("group=key");
    expect(html).toContain("group=model");
  });

  it("wires tab=usage into every dashboard filter and reset link", () => {
    for (const marker of [
      'params={{ tab: "usage", range: range.key, ...rangeParams, metric, group }}',
      'params={{ tab: "usage", ...scopeParams, metric, group }}',
      'params={{ tab: "usage", ...scopeParams, range: range.key, ...rangeParams, group }}',
      'params={{ tab: "usage", ...scopeParams, range: range.key, ...rangeParams, metric }}',
      'href={`${BASE_PATH}?tab=usage&reset=1`}',
    ]) {
      expect(DASHBOARD, marker).toContain(marker);
    }
  });
});

describe("dashboard tab state, cookie replay and legacy links", () => {
  it("defaults bare /dashboard to keys and carries filters only for a usage view", () => {
    expect(DASHBOARD).toContain('first(sp.tab) === "usage" ? "usage" : "key"');
    expect(DASHBOARD).toContain("const usageParamsPresent =");
    expect(DASHBOARD).toContain('tab === "usage" ||');
    expect(DASHBOARD).toContain("if (usageParamsPresent)");
    expect(DASHBOARD).toContain('q.set("tab", target)');
  });

  it("uses tab-aware middleware cookie helpers for persist/replay/reset", () => {
    expect(MIDDLEWARE).toContain("usageViewCookieForRequest(");
    expect(MIDDLEWARE).toContain("request.method");
    expect(MIDDLEWARE).toContain("request.headers");
    expect(MIDDLEWARE).toContain("usageViewResetSearch(cleanPath, url.searchParams)");
    expect(MIDDLEWARE).toContain("usageViewReplaySearch(url.searchParams, stored ?? null)");
  });

  it("disables prefetch on usage navigation and keeps reset a full GET", () => {
    expect(DASHBOARD).toContain("prefetch={false}");
    expect(USAGE_CONTROLS).toContain("prefetch={false}");
    const reset = USAGE_CONTROLS.slice(USAGE_CONTROLS.indexOf("export function UsageFilterReset"));
    expect(reset).toMatch(/<a\s/);
    expect(reset.slice(0, reset.indexOf("</a>") + 4)).not.toContain("<Link");
  });

  it("sends the legacy route and config redirect to the usage tab", () => {
    expect(OLD_USAGE_PAGE).toContain('params.set("tab", "usage")');
    expect(OLD_USAGE_PAGE).toContain("redirect(`/dashboard?${query}`)");
    expect(NEXT_CONFIG).toContain(
      '{ source: "/dashboard/usage", destination: "/dashboard?tab=usage", permanent: true }',
    );
  });
});
