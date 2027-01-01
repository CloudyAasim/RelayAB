/**
 * Regression guards for the split dashboard routes.
 *
 * Keys live at /dashboard/keys and usage at /dashboard/usage. The old
 * /dashboard?tab=... bookmarks redirect to those routes with their filters,
 * usage controls stay on the canonical path, and the cookie/prefetch rules
 * follow the new path.
 */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { UsageScopePicker } from "@/components/usage/UsageScopePicker";
import { UsageRangePicker } from "@/components/usage/UsageRangePicker";
import { UsageViewTabs } from "@/components/usage/UsageViewTabs";
import { legacyDashboardDestination } from "@/lib/usage/view-prefs";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");

const DASHBOARD = read("src", "app", "(user)", "dashboard", "page.tsx");
const KEYS_PAGE = read("src", "app", "(user)", "dashboard", "keys", "page.tsx");
const USAGE_PAGE = read("src", "app", "(user)", "dashboard", "usage", "page.tsx");
const USAGE_CONTROLS = read("src", "components", "usage", "UsageFilterControls.tsx");
const MIDDLEWARE = read("src", "middleware.ts");
const NEXT_CONFIG = read("next.config.mjs");

const params = {
  range: "30d",
  metric: "tokens",
  group: "model",
  scope: "key",
  keyId: "k1",
};

function markup(element: React.ReactElement): string {
  return renderToStaticMarkup(element);
}

describe("canonical usage route keeps every filter", () => {
  it("writes scope links and GET forms to /dashboard/usage without a tab param", () => {
    const scope = markup(
      h(UsageScopePicker, {
        basePath: "/dashboard/usage",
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
    expect(scope).toContain('href="/dashboard/usage?');
    expect(scope).toContain('action="/dashboard/usage"');
    expect(scope).not.toContain("tab=usage");

    const range = markup(
      h(UsageRangePicker, {
        basePath: "/dashboard/usage",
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
    expect(range).toContain('href="/dashboard/usage?');
    expect(range).not.toContain("tab=usage");
  });

  it("keeps metric and group tabs on the canonical path", () => {
    const html = markup(
      h(UsageViewTabs, {
        basePath: "/dashboard/usage",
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
    expect(html).toContain('href="/dashboard/usage?');
    expect(html).toContain("group=key");
    expect(html).toContain("group=model");
    expect(html).not.toContain("tab=usage");
  });

  it("wires every usage filter and reset link to /dashboard/usage", () => {
    expect(USAGE_PAGE).toContain('const BASE_PATH = "/dashboard/usage";');
    for (const marker of [
      'params={{ range: range.key, ...rangeParams, metric, group }}',
      'params={{ ...scopeParams, metric, group }}',
      'params={{ ...scopeParams, range: range.key, ...rangeParams, group }}',
      'params={{ ...scopeParams, range: range.key, ...rangeParams, metric }}',
      'href={`${BASE_PATH}?reset=1`}',
    ]) {
      expect(USAGE_PAGE, marker).toContain(marker);
    }
    expect(USAGE_PAGE).not.toContain('tab: "usage"');
    expect(USAGE_PAGE).not.toContain("?tab=usage");
    expect(USAGE_PAGE).toContain("<UsageReportView");
  });

  it("keeps the reset a full GET and disables Link prefetch", () => {
    expect(USAGE_CONTROLS).toContain("prefetch={false}");
    const reset = USAGE_CONTROLS.slice(USAGE_CONTROLS.indexOf("export function UsageFilterReset"));
    expect(reset).toMatch(/<a\s/);
    expect(reset.slice(0, reset.indexOf("</a>") + 4)).not.toContain("<Link");
  });
});

describe("legacy dashboard links and auth", () => {
  it("redirects old tab views to their real routes while keeping filters", () => {
    expect(DASHBOARD).toContain("legacyDashboardDestination(sp)");
    expect(DASHBOARD).toContain("redirect(destination)");
    expect(DASHBOARD).toContain('id="assistant-key"');
    expect(DASHBOARD).toContain('href="/dashboard/keys"');
    expect(DASHBOARD).toContain('href="/dashboard/usage"');

    expect(
      legacyDashboardDestination({ tab: "usage", range: "7d", scope: "key", keyId: "k1" }),
    ).toBe("/dashboard/usage?range=7d&scope=key&keyId=k1");
    expect(legacyDashboardDestination({ tab: "key", reset: "1" })).toBe(
      "/dashboard/keys?reset=1",
    );
    expect(legacyDashboardDestination({ tab: "key", tag: ["a", "b"] })).toBe(
      "/dashboard/keys?tag=a&tag=b",
    );
    expect(legacyDashboardDestination({ tab: "usage" })).toBe("/dashboard/usage");
    expect(legacyDashboardDestination({})).toBeNull();
    expect(legacyDashboardDestination({ tab: "other" })).toBeNull();
  });

  it("keeps every dashboard page behind the login gate", () => {
    for (const [name, src] of [
      ["dashboard", DASHBOARD],
      ["keys", KEYS_PAGE],
      ["usage", USAGE_PAGE],
    ] as const) {
      expect(src, name).toContain("getCurrentUser()");
      expect(src, name).toContain('redirect("/login")');
    }
  });

  it("removes the old next.config redirect", () => {
    expect(NEXT_CONFIG).not.toContain('source: "/dashboard/usage"');
    expect(NEXT_CONFIG).not.toContain('destination: "/dashboard?tab=usage"');
  });

  it("keeps middleware cookie hooks and prefetch protection", () => {
    expect(MIDDLEWARE).toContain("usageViewCookieForRequest(");
    expect(MIDDLEWARE).toContain("request.method");
    expect(MIDDLEWARE).toContain("request.headers");
    expect(MIDDLEWARE).toContain("usageViewResetSearch(cleanPath, url.searchParams)");
    expect(MIDDLEWARE).toContain("usageViewReplaySearch(url.searchParams, stored ?? null)");
  });
});
