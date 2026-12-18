/**
 * tests/unit/site-brand.test.ts
 *
 * 系统设置 → 站点信息: the stored brand, the icon ordering, and the public
 * icon endpoint. These are what make the site name, introduction, feedback
 * contact and uploaded icons reach every surface from one place.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { getSettings, updateSettings, type SiteIcon } from "@/lib/db/settings";
import { brandFromSettings, siteNameFromSettings } from "@/lib/site";
import { supportContactHref, siteIconUrl } from "@/lib/site-brand";
import { GET as getIcon } from "@/app/api/site-icons/[id]/route";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16"/></svg>`;

function icon(over: Partial<SiteIcon> & { id: string; kind: SiteIcon["kind"] }): SiteIcon {
  return {
    type: "image/svg+xml",
    data: `data:image/svg+xml;base64,${Buffer.from(SVG).toString("base64")}`,
    priority: 0,
    ...over,
  };
}

describe("site brand settings", () => {
  beforeEach(() => {
    __resetDbForTest();
  });

  it("round-trips icons through the settings table and drops them when cleared", async () => {
    const icons = [
      icon({ id: "app-1", kind: "app", priority: 0 }),
      icon({ id: "fav-1", kind: "favicon", priority: 0 }),
      icon({ id: "fav-2", kind: "favicon", priority: 1 }),
    ];
    await updateSettings({ siteIcons: icons });
    expect((await getSettings()).siteIcons).toEqual(icons);

    await updateSettings({ siteIcons: [] });
    expect((await getSettings()).siteIcons).toBeUndefined();
  });

  it("picks the highest-priority app icon and orders favicons by priority", () => {
    const brand = brandFromSettings({
      siteName: "  我的中转站 ",
      siteDescription: " 一句话简介 ",
      supportContact: " help@example.com ",
      siteIcons: [
        icon({ id: "fav-late", kind: "favicon", priority: 2 }),
        icon({ id: "fav-first", kind: "favicon", priority: 0 }),
        icon({ id: "app-late", kind: "app", priority: 5 }),
        icon({ id: "app-first", kind: "app", priority: 1 }),
      ],
    });
    expect(brand.name).toBe("我的中转站");
    expect(brand.description).toBe("一句话简介");
    expect(brand.supportContact).toBe("help@example.com");
    expect(brand.appIconUrl).toBe(siteIconUrl("app-first"));
    expect(brand.favicons.map((f) => f.id)).toEqual(["fav-first", "fav-late"]);
    expect(brand.favicons[0].url).toBe(siteIconUrl("fav-first"));
  });

  it("falls back to the default name when nothing is configured", () => {
    expect(brandFromSettings({}).name).toBe("RelayAB");
    expect(brandFromSettings({}).appIconUrl).toBeNull();
    expect(brandFromSettings({}).favicons).toEqual([]);
  });

  it("turns URLs and e-mail addresses into links, and leaves other text alone", () => {
    expect(supportContactHref("https://help.example.com")).toBe("https://help.example.com");
    expect(supportContactHref("help@example.com")).toBe("mailto:help@example.com");
    expect(supportContactHref("QQ 群 123456")).toBeNull();
    expect(supportContactHref("  ")).toBeNull();
  });

  it("uses the legacy RELAY_SITE_NAME only when the setting is empty", () => {
    const previous = process.env.RELAY_SITE_NAME;
    process.env.RELAY_SITE_NAME = "EnvName";
    try {
      expect(siteNameFromSettings({ siteName: "" })).toBe("EnvName");
      expect(siteNameFromSettings({ siteName: "DbName" })).toBe("DbName");
    } finally {
      if (previous === undefined) delete process.env.RELAY_SITE_NAME;
      else process.env.RELAY_SITE_NAME = previous;
    }
  });

  it("serves an uploaded icon as its own content type, and 404s for an unknown id", async () => {
    await updateSettings({ siteIcons: [icon({ id: "app-1", kind: "app" })] });
    const res = await getIcon(new Request("https://relay.test/api/site-icons/app-1"), {
      params: Promise.resolve({ id: "app-1" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(await res.text()).toBe(SVG);

    const missing = await getIcon(new Request("https://relay.test/api/site-icons/nope"), {
      params: Promise.resolve({ id: "nope" }),
    });
    expect(missing.status).toBe(404);
  });
});
