/**
 * tests/unit/panel-pages.test.tsx
 *
 * The personal panel is a summary worktop, not an essay: two large clickable
 * featured tiles (keys / usage) with genuine small figures, a compact secondary
 * navigation, real latest-notice data, honest unavailable states, and a zero
 * balance that points at real valid plans or an admin. No key table, no usage
 * charts, no plaintext, and the assistant credential is not counted as a key.
 */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { KeyRound, BarChart3, Package } from "lucide-react";
import {
  PanelFeaturedTile,
  PanelNavTile,
  formatPanelQuota,
  panelAssistantState,
} from "@/components/shared/ServicePanelTiles";
import { DICTS } from "@/lib/i18n/dict";
import { formatCredits, formatNumber } from "@/lib/utils";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");
const page = read("src", "app", "(user)", "dashboard", "page.tsx");
const controls = read("src", "components", "shared", "ServicePanelTiles.tsx");
const adminOverview = read("src", "app", "(admin)", "admin", "page.tsx");
const sectionLayout = read("src", "components", "layouts", "SectionPageLayout.tsx");

describe("panel tiles are real links with summaries", () => {
  it("featured tile is a focusable link carrying icon, title and summary", () => {
    const html = renderToStaticMarkup(
      h(PanelFeaturedTile, {
        id: "assistant-key",
        href: "/dashboard/keys",
        icon: KeyRound,
        title: "接口密钥",
        summary: h("span", null, "2 keys"),
        hint: "empty hint",
      }),
    );
    expect(html).toContain('href="/dashboard/keys"');
    expect(html).toContain('id="assistant-key"');
    expect(html).toContain("接口密钥");
    expect(html).toContain("2 keys");
    expect(html).toContain("break-words");
    expect(html).not.toContain("truncate");
    expect(html).toContain("focus-visible:ring-2");
  });
  it("nav tile is a compact focusable link with optional badge", () => {
    const html = renderToStaticMarkup(
      h(PanelNavTile, { href: "/dashboard/plans", icon: Package, label: "套餐", badge: h("span", null, "1") }),
    );
    expect(html).toContain('href="/dashboard/plans"');
    expect(html).toContain("min-h-11");
    expect(html).toContain("break-words");
    expect(html).not.toContain("truncate");
  });
});

describe("panel data uses the original quota unit and honest assistant state", () => {
  it("formats credits and tokens differently", () => {
    expect(formatPanelQuota("credits", 12_345, "en")).toBe(formatCredits(12_345, "en"));
    expect(formatPanelQuota("tokens", 12_345, "en")).toBe(formatNumber(12_345, "en"));
    expect(formatPanelQuota("tokens", 250_000, "zh-CN")).toBe(formatNumber(250_000, "zh-CN"));
    expect(formatPanelQuota("tokens", 250_000, "zh-CN")).not.toBe(
      formatCredits(250_000, "zh-CN"),
    );
  });

  it("distinguishes a missing credential from an existing disabled one", () => {
    expect(panelAssistantState(null)).toBe("missing");
    expect(panelAssistantState(undefined)).toBe("missing");
    expect(panelAssistantState({ enabled: false, key: { enabled: true } })).toBe("disabled");
    expect(panelAssistantState({ enabled: true, key: { enabled: false } })).toBe("disabled");
    expect(panelAssistantState({ enabled: true, key: { enabled: true } })).toBe("enabled");
  });
});

describe("panel page: summaries, navigation, honest states", () => {
  it("features keys and usage as shared large tiles, with no table or charts", () => {
    expect(page).toContain('from "@/components/shared/ServicePanelTiles"');
    expect(page).toContain("<PanelFeaturedTile");
    expect(page).toContain("<PanelNavTile");
    expect(page).toContain('href="/dashboard/keys"');
    expect(page).toContain('href="/dashboard/usage"');
    expect(page).toContain('id="assistant-key"');
    expect(page).toMatch(/id="assistant-key"\s+href="\/dashboard\/keys"/);
    expect(page).toContain("md:grid-cols-2");
    expect(page).not.toContain("AllocationSummary");
    expect(page).not.toContain("UsageReportView");
    expect(page).not.toContain("<UsageScopePicker");
    expect(page).not.toContain("<KeyStatusBadge");
    expect(page).not.toContain("<Table");
  });

  it("secondary navigation covers plans/tests/assistant/announcements/docs/settings", () => {
    for (const href of [
      "/dashboard/plans",
      "/dashboard/models",
      "/dashboard/assistant",
      "/dashboard/announcements",
      "/dashboard/docs",
      "/dashboard/settings",
    ]) {
      expect(page, href).toContain('href="' + href + '"');
    }
    expect(page).toContain("grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6");
  });

  it("formats balance and used quota in their original credits or tokens unit", () => {
    expect(page).toContain("cachedGetUserById(sessionUser.id)");
    expect(page).toContain("formatPanelQuota(fullUser.quotaType, remaining, locale)");
    expect(page).toContain("formatPanelQuota(fullUser.quotaType, quotaUsed, locale)");
    expect(page).not.toContain("formatCredits(remaining, locale)");
    expect(page).not.toContain("formatCredits(quotaUsed, locale)");
    expect(page).toContain("formatCredits(usageSummary.creditsUsed, locale)");
    expect(page).toContain("formatNumber(usageSummary.requests, locale)");
    expect(page).toContain('t("admin.keys.create.quotaType." + fullUser.quotaType)');
    expect(page).toContain("usageUnavailable = true");
    expect(page).toContain('t("dashboard.panel.unavailable")');
  });

  it("handles >200 keys, keeps keyStatus counts, and shows plans once", () => {
    expect(page).toContain("const keys = keyPage.keys;");
    expect(page).toContain("const keysTruncated = keyPage.nextCursor !== null;");
    expect(page).toContain("const keyCount = keysTruncated ?");
    expect(page).toContain('keys.filter((k) => keyStatus(k) === "enabled").length');
    expect(page).toContain("activeKeyCount: keys.filter((k) => k.enabled).length");
    expect(page).not.toContain("keys.length + (assistantCredential");
    expect(page).toContain("listPlans({ enabledOnly: true })");
    expect(page).toContain("!isLocalPlan(p) && (fullUser?.allowedPlans ?? []).includes(p.id)");
    expect(page).toContain("validPlans > 0 ?");
    expect(page).toContain('t("dashboard.panel.validPlans", { count: validPlans })');
    expect(page).toContain('t("dashboard.pool.contactAdmin")');
    expect(page).toContain("fullUser ? (");
    expect(page).toContain("{validPlans}");
    expect((page.match(/href="\/dashboard\/plans"/g) ?? []).length).toBe(1);
  });

  it("assistant status is missing or disabled honestly, and announcements fail honestly", () => {
    expect(page).toContain("panelAssistantState(assistantCredential)");
    expect(page).toContain('assistantState === "enabled"');
    expect(page).toContain('assistantState === "disabled"');
    expect(page).toContain('t("assistant.credential.status.none")');
    expect(page).toContain("listPublishedAnnouncements()");
    expect(page).toContain("announcementsUnavailable = true");
    expect(page).toContain("announcementsUnavailable ? (");
    expect(page).toContain("formatDate(latest.createdAt, timeZone)");
    expect(page).toContain("/dashboard/announcements/");
    expect(page).toContain("latest.id");
    expect(page).toContain('t("dashboard.panel.noAnnouncements")');
  });

  it("stacks cleanly on phones with touch targets and wrapping copy", () => {
    expect(page).toContain('className="grid gap-4 md:grid-cols-2"');
    expect(page).toContain('className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"');
    expect(page).toContain("flex flex-wrap items-center gap-x-6");
    expect(page).toContain("break-words");
    expect(controls).toContain("min-h-11 min-w-0");
    expect(controls).toContain("break-words");
  });

  it("uses only the signed-in account and keeps personal links out of admin", () => {
    expect(page).toContain("getCurrentUser()");
    expect(page).toContain('redirect("/login")');
    for (const call of [
      "cachedGetUserById(sessionUser.id)",
      "cachedListApiKeysByUser(sessionUser.id, 200)",
      "getAssistantCredential(sessionUser.id)",
      "listApiKeyIdsForUsage(sessionUser.id)",
    ]) {
      expect(page).toContain(call);
    }
    expect(page).not.toMatch(/\bsp\.(?:userId|keyId|model)\b/);
    expect(page).not.toMatch(/href[=:]\s*"\/admin\b/);
  });

  it("uses the 1200px work surface that the admin overview also uses", () => {
    expect(page).toContain("<SectionPageLayout headerInline>");
    expect(sectionLayout).toContain("max-w-[1200px]");
    expect(adminOverview).toContain("mx-auto w-full max-w-[1200px]");
  });

  it("has every static and dynamic panel message in both locales", () => {
    const keys = new Set(
      [...page.matchAll(/t\("([A-Za-z0-9_.]+[A-Za-z0-9_])"/g)].map((match) => match[1]),
    );
    keys.add("admin.keys.create.quotaType.credits");
    keys.add("admin.keys.create.quotaType.tokens");
    for (const key of keys) {
      expect(DICTS["zh-CN"][key], key).toBeTruthy();
      expect(DICTS.en[key], key).toBeTruthy();
    }
    const code = page.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    expect(code).not.toMatch(/[\u3400-\u9fff]/);
  });
});

describe("shared ServicePanelTiles adoption", () => {
  it("is genuinely used by both the personal and admin panels", () => {
    expect(page).toContain("<PanelFeaturedTile");
    expect(page).toContain("<PanelNavTile");
    expect(adminOverview).toContain("<PanelNavTile");
  });
});

describe("admin panel shares the tiles and genuine sources", () => {
  const admin = read("src", "app", "(admin)", "admin", "page.tsx");
  it("imports the shared nav tiles and reads genuine totals for the data strip", () => {
    expect(admin).toContain('from "@/components/shared/ServicePanelTiles"');
    expect(admin).toContain("<StatCell");
    expect(admin).toContain("<PanelNavTile");
    expect(admin).toContain("rounded-lg border border-border bg-card px-4 py-3");
    expect(admin).toContain('href="/admin/accounts/users"');
    expect(admin).toContain('href="/admin/providers"');
    expect(admin).toContain("countUsers()");
    expect(admin).toContain("listRecentUsers(RECENT_USERS)");
    expect(admin).toContain("listProviders()");
    expect(admin).toContain("listPlans()");
    expect(admin).toContain("providers.filter((p) => p.enabled).length");
    expect(admin).toContain('keyStatus(k) === "enabled"');
    expect(admin).toContain("Promise.allSettled([");
    expect(admin).toContain("valueOrNull(");
    expect(admin).not.toContain("await Promise.all([");
  });
  it("grouped directory reaches every admin destination; failures say unavailable", () => {
    for (const href of [
      "/admin/accounts/users",
      "/admin/accounts/groups",
      "/admin/accounts/keys",
      "/admin/providers",
      "/admin/providers/media",
      "/admin/providers/search",
      "/admin/providers/other",
      "/admin/providers/plans",
      "/admin/model-notes",
      "/admin/announcements",
      "/admin/docs",
      "/admin/settings",
    ]) {
      expect(admin, href).toContain('href: "' + href + '"');
    }
    // Usage is a data-strip cell (total + link), not a directory tile.
    expect(admin).toContain('href="/admin/usage"');
    expect(admin).toContain('t("nav.group.accounts")');
    expect(admin).toContain('t("nav.group.providers")');
    expect(admin).toContain('t("nav.group.system")');
    expect(admin).toContain('t("dashboard.panel.unavailable")');
    expect(admin).toContain("grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5");
    expect(admin).toContain("admin.overview.totalsUnavailable");
    expect(admin).toContain("admin.overview.loadFailed");
    const links = [...admin.matchAll(/href(?:=|: )"(\/admin[^"]+)"/g)].map((match) => match[1]);
    // Strip and directory both link the hubs and the accounts/keys/plans cells.
    expect(links.filter((href) => href === "/admin/accounts/users")).toHaveLength(2);
    expect(links.filter((href) => href === "/admin/providers")).toHaveLength(2);
    expect(new Set(links).size).toBe(13);
    expect(admin).toContain("planCount");
    expect((admin.match(/href: "\/admin\/providers\/plans"/g) ?? []).length).toBe(1);
  });
  it("keeps the real low-level usage preview; the strip replaces the featured cards", () => {
    expect(admin).toContain("sumAllTimeCached(usageKeyIds)");
    expect(admin).toContain("listRecentUsage(usageKeyIds, { limit })");
    expect(admin).not.toContain("<PanelFeaturedTile");
    expect((admin.match(/<StatCell/g) ?? []).length).toBe(5);
    expect(admin).not.toContain("<Table");
    expect(admin).toContain("max-w-[1200px]");
  });
});
