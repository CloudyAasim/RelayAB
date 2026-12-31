/**
 * tests/unit/providers-hub.test.ts
 *
 * Model, media, search and subscription-plan providers are views of one thing,
 * so they are one entry in the sidebar and one heading with a tab bar — not
 * separate entries that look unrelated.
 *
 * What has to stay true:
 *  - every route still exists and is still reachable (docs and old links point
 *    at them), each rendering its own table inside the shared shell,
 *  - the sidebar has exactly one provider entry, and it lights up on all of
 *    them,
 *  - and the tab bar's labels exist in both dictionaries.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

import { translate } from "@/lib/i18n/dict";

const SRC = join(__dirname, "..", "..", "src");
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf-8");

describe("provider hub", () => {
  const pages = [
    ["providers", "models"],
    ["media-providers", "media"],
    ["search", "search"],
    ["other-providers", "others"],
    ["plans", "plans"],
  ] as const;

  it.each(pages)("route %s renders inside the shared shell", (dir, active) => {
    const page = read("app", "(admin)", "admin", dir, "page.tsx");
    expect(page).toContain('from "@/components/admin/ProvidersShell"');
    expect(page).toContain(`active="${active}"`);
    expect(page).toContain("<ProvidersShell");
  });

  it("sidebar has one entry that stands for every provider route", () => {
    const layout = read("lib", "navigation.ts");
    expect(layout).toContain('href: "/admin/providers"');
    expect(layout).toContain('"/admin/providers/media"');
    expect(layout).toContain('"/admin/providers/search"');
    expect(layout).toContain('"/admin/providers/other"');
    expect(layout).toContain('"/admin/providers/plans"');
    expect(layout).not.toContain('href: "/admin/media-providers", labelKey');
    expect(layout).not.toContain('href: "/admin/search", labelKey');
    // The active check must consult altHrefs, or the media and search tabs
    // would look like leaving the section.
    const shell = read("components", "layouts", "AuthenticatedLayout.tsx");
    expect(shell).toContain("item.altHrefs?.some");
  });

  it("renders the canonical accounts group page as a real route", () => {
    const page = read("app", "(admin)", "admin", "accounts", "groups", "page.tsx");
    const config = readFileSync(join(__dirname, "..", "..", "next.config.mjs"), "utf-8");
    expect(page).toContain('from "@/features/admin/groups"');
    expect(config).toContain('source: "/admin/groups", destination: "/admin/accounts/groups", permanent: true');
    expect(config).not.toContain('{ source: "/admin/accounts/groups", destination: "/admin/groups" }');
  });

  it("tab labels exist in both dictionaries", () => {
    for (const key of [
      "admin.providers.hub.title",
      "admin.providers.tabs.label",
      "admin.providers.tabs.models",
      "admin.providers.tabs.media",
      "admin.providers.tabs.search",
      "admin.providers.tabs.others",
      "admin.providers.tabs.plans",
    ]) {
      expect(translate("zh-CN", key)).not.toBe(key);
      expect(translate("en", key)).not.toBe(key);
    }
  });
});
