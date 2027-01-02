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
 *  - the sidebar has one provider parent and one account parent, and their
 *    altHrefs light up every child route,
 *  - and the tab bar's labels exist in both dictionaries.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

import { translate } from "@/lib/i18n/dict";
import { SUBPAGES, sectionsForSpace } from "@/lib/navigation";

const SRC = join(__dirname, "..", "..", "src");
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf-8");

describe("provider hub", () => {
  const pages = [
    [
      "providers",
      "models",
      ["app", "(admin)", "admin", "providers", "page.tsx"],
      ["app", "(admin)", "admin", "providers", "page.tsx"],
      null,
    ],
    [
      "media",
      "media",
      ["app", "(admin)", "admin", "providers", "media", "page.tsx"],
      ["features", "admin", "providers", "media", "MediaProvidersPage.tsx"],
      "@/features/admin/providers/media",
    ],
    [
      "search",
      "search",
      ["app", "(admin)", "admin", "providers", "search", "page.tsx"],
      ["features", "admin", "providers", "search", "SearchProvidersPage.tsx"],
      "@/features/admin/providers/search",
    ],
    [
      "other",
      "others",
      ["app", "(admin)", "admin", "providers", "other", "page.tsx"],
      ["features", "admin", "providers", "other", "OtherProvidersPage.tsx"],
      "@/features/admin/providers/other",
    ],
    [
      "plans",
      "plans",
      ["app", "(admin)", "admin", "providers", "plans", "page.tsx"],
      ["features", "admin", "providers", "plans", "PlansPage.tsx"],
      "@/features/admin/providers/plans",
    ],
  ] as const;

  it.each(pages)("route %s renders inside the shared shell", (_name, active, routePath, sourcePath, feature) => {
    const page = read(...routePath);
    const source = read(...sourcePath);
    expect(source).toContain('from "@/components/admin/ProvidersShell"');
    expect(source).toContain(`active="${active}"`);
    expect(source).toContain("<ProvidersShell");
    if (feature) {
      expect(page).toContain(`from "${feature}"`);
      expect(page).toContain("export default");
    }
  });

  it("sidebar has one provider parent and one account parent; altHrefs cover every child", () => {
    const adminItems = sectionsForSpace("admin").flatMap((section) => section.items);
    const personalItems = sectionsForSpace("personal").flatMap((section) => section.items);
    expect(new Set(adminItems.map((item) => item.href)).size).toBe(adminItems.length);
    expect(new Set(personalItems.map((item) => item.href)).size).toBe(personalItems.length);

    const providerParents = adminItems.filter((item) =>
      item.href === "/admin/providers" || item.href.startsWith("/admin/providers/"),
    );
    expect(providerParents).toHaveLength(1);
    expect(providerParents[0].href).toBe("/admin/providers");
    const providerChildren = SUBPAGES["/admin/providers"]
      .map((item) => item.href)
      .filter((href) => href !== "/admin/providers");
    expect([...(providerParents[0].altHrefs ?? [])].sort()).toEqual([...providerChildren].sort());
    expect(adminItems.some((item) => item.href === "/admin/providers/media")).toBe(false);

    const accountParents = adminItems.filter((item) =>
      item.href === "/admin/accounts/users" || item.href.startsWith("/admin/accounts/"),
    );
    expect(accountParents).toHaveLength(1);
    expect(accountParents[0].href).toBe("/admin/accounts/users");
    const accountChildren = SUBPAGES["/admin/accounts/users"]
      .map((item) => item.href)
      .filter((href) => href !== "/admin/accounts/users");
    expect([...(accountParents[0].altHrefs ?? [])].sort()).toEqual([...accountChildren].sort());
    expect(
      adminItems.some(
        (item) => item.href === "/admin/accounts/groups" || item.href === "/admin/accounts/keys",
      ),
    ).toBe(false);

    expect(
      personalItems.some(
        (item) =>
          item.href.startsWith("/admin/providers") || item.href.startsWith("/admin/accounts"),
      ),
    ).toBe(false);

    const layout = read("lib", "navigation.ts");
    expect(layout).not.toContain('href: "/admin/media-providers", labelKey');
    expect(layout).not.toContain('href: "/admin/search", labelKey');
    const shell = read("components", "layouts", "AuthenticatedLayout.tsx");
    expect(shell).toContain("<aside");
    expect(shell).toContain("section.items.map(sidebarLink)");
    expect(shell).toContain("(item.altHrefs ?? []).some((href) => isNavItemActive(pathname, href))");
    expect(shell).toContain("bg-sidebar-accent font-medium text-sidebar-foreground");
  });

  it("serves the four provider tabs from real routes and keeps their 308 redirects", () => {
    const config = readFileSync(join(__dirname, "..", "..", "next.config.mjs"), "utf-8");
    const routes = [
      ["/admin/media-providers", "/admin/providers/media", "media"],
      ["/admin/search", "/admin/providers/search", "search"],
      ["/admin/other-providers", "/admin/providers/other", "other"],
      ["/admin/plans", "/admin/providers/plans", "plans"],
    ] as const;
    for (const [oldPath, canonical, segment] of routes) {
      const page = read("app", "(admin)", "admin", "providers", segment, "page.tsx");
      expect(page).toContain(`@/features/admin/providers/${segment}`);
      expect(config).toContain(`source: "${oldPath}", destination: "${canonical}", permanent: true`);
      expect(config).not.toContain(`{ source: "${canonical}", destination: "${oldPath}" }`);
    }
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
