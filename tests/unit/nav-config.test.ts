/**
 * Regression guard for RB-001: ADMIN_NAV missing "/dashboard/settings" entry.
 *
 * The sidebar is rendered by picking USER_NAV or ADMIN_NAV based on role and
 * then mapping over sections → items.  There is no per-item filter, so
 * "does ADMIN_NAV contain X?" is exactly equivalent to "can an admin reach X?".
 *
 * Scope: mostly the personal section (where RB-001 was found). The admin
 * group is checked only for the announcement publishing page, which was added
 * deliberately and would be unreachable if it were left out.
 */
import { describe, it, expect } from "vitest";
import { USER_NAV, ADMIN_NAV } from "@/components/layouts/AuthenticatedLayout";

/** ADMIN_NAV's personal section (labelKey === "nav.sidebar.personal"). */
function adminPersonalItems() {
  return ADMIN_NAV.find((s) => s.labelKey === "nav.sidebar.personal")?.items ?? [];
}

/** USER_NAV's personal section — the same label and order an admin sees. */
function userPersonalItems() {
  return USER_NAV.find((s) => s.labelKey === "nav.sidebar.personal")?.items ?? [];
}

function findItem(items: ReturnType<typeof adminPersonalItems>, href: string) {
  return items.find((i) => i.href === href);
}

describe("nav config: RB-001 regression guard", () => {
  describe("USER_NAV personal section", () => {
    it("contains /dashboard/settings", () => {
      expect(findItem(userPersonalItems() as any, "/dashboard/settings")).toBeDefined();
    });

    it("every item has a non-empty labelKey", () => {
      const missing = userPersonalItems().filter((i: any) => !i.labelKey);
      expect(missing).toEqual([]);
    });

    it("every item has a non-empty titleKey", () => {
      const missing = userPersonalItems().filter((i: any) => !i.titleKey);
      expect(missing).toEqual([]);
    });
  });

  describe("ADMIN_NAV personal section (RB-001 guard)", () => {
    it("contains /dashboard/settings", () => {
      expect(findItem(adminPersonalItems(), "/dashboard/settings")).toBeDefined();
    });

    it("USER_NAV and ADMIN_NAV personal both have /dashboard/settings", () => {
      expect(findItem(userPersonalItems() as any, "/dashboard/settings")).toBeDefined();
      expect(findItem(adminPersonalItems(), "/dashboard/settings")).toBeDefined();
    });

    it("every item has a non-empty labelKey", () => {
      const missing = adminPersonalItems().filter((i) => !i.labelKey);
      expect(missing).toEqual([]);
    });

    it("every item has a non-empty titleKey", () => {
      const missing = adminPersonalItems().filter((i) => !i.titleKey);
      expect(missing).toEqual([]);
    });
  });

  /**
   * The announcement centre has to be reachable from both sides, and the
   * publishing screen from the admin group — the same "is it in NAV?" question
   * as RB-001, for a page that was added rather than forgotten.
   */
  describe("announcements are reachable", () => {
    it("a user reaches /dashboard/announcements from the personal section", () => {
      expect(findItem(userPersonalItems() as any, "/dashboard/announcements")).toBeDefined();
    });

    it("an admin reaches /dashboard/announcements from the personal section", () => {
      // An admin reads the notices too; the centre is not an admin-only page.
      expect(findItem(adminPersonalItems(), "/dashboard/announcements")).toBeDefined();
    });

    it("an admin reaches /admin/announcements from the admin group", () => {
      const adminGroup =
        ADMIN_NAV.find((s) => s.labelKey === "nav.sidebar.admin")?.items ?? [];
      expect(findItem(adminGroup, "/admin/announcements")).toBeDefined();
    });

    it("the publishing page is not in the reader's nav", () => {
      // `/admin/announcements` redirects a non-admin to the dashboard anyway;
      // offering the link would be a control that only refuses.
      expect(findItem(userPersonalItems() as any, "/admin/announcements")).toBeUndefined();
    });

    it("both spellings carry the label and title the sidebar prints", () => {
      const centre = findItem(adminPersonalItems(), "/dashboard/announcements");
      expect(centre?.labelKey).toBe("announcements.title");
      expect(centre?.titleKey).toBe("announcements.title");

      const adminGroup =
        ADMIN_NAV.find((s) => s.labelKey === "nav.sidebar.admin")?.items ?? [];
      const publishing = findItem(adminGroup, "/admin/announcements");
      expect(publishing?.labelKey).toBe("nav.announcements");
      expect(publishing?.titleKey).toBe("admin.announcements.title");
    });
  });
});

describe("admin sidebar: personal area and docs groups", () => {
  it("the admin's personal area equals the user's: same pages, same names, same order", () => {
    expect(adminPersonalItems().map((i) => i.href)).toEqual(
      userPersonalItems().map((i: any) => i.href),
    );
    expect(adminPersonalItems().map((i) => i.labelKey)).toEqual(
      userPersonalItems().map((i: any) => i.labelKey),
    );
    // The old admin-only name for the dashboard no longer differs from the user's.
    expect(adminPersonalItems()[0].labelKey).toBe("nav.dashboard");
  });

  it("admin docs sits in the admin group and user docs in the personal group", () => {
    const adminGroup = ADMIN_NAV.find((s) => s.labelKey === "nav.sidebar.admin")?.items ?? [];
    expect(findItem(adminGroup, "/admin/docs")).toBeDefined();
    expect(findItem(adminPersonalItems(), "/dashboard/docs")).toBeDefined();
    expect(findItem(adminPersonalItems(), "/dashboard/docs")?.labelKey).toBe("nav.docs");
    // The old separate "reference" group that held both documents is gone.
    expect(ADMIN_NAV.some((s) => s.labelKey === "nav.sidebar.reference")).toBe(false);
  });

  it("the admin group follows 概览 → 用量 → 账号 → 服务商 → 模型说明 → 公告 → 管理员文档 → 系统设置", () => {
    const adminGroup = ADMIN_NAV.find((s) => s.labelKey === "nav.sidebar.admin")?.items ?? [];
    expect(adminGroup.map((item) => item.href)).toEqual([
      "/admin",
      "/admin/usage",
      "/admin/accounts/users",
      "/admin/providers",
      "/admin/model-notes",
      "/admin/announcements",
      "/admin/docs",
      "/admin/settings",
    ]);
  });

  it("the personal group follows 面板 → 套餐 → AI 助手 → 测试 → 公告 → 文档 → 设置", () => {
    const expected = [
      "/dashboard",
      "/dashboard/keys",
      "/dashboard/usage",
      "/dashboard/plans",
      "/dashboard/assistant",
      "/dashboard/models",
      "/dashboard/announcements",
      "/dashboard/docs",
      "/dashboard/settings",
    ];
    expect(userPersonalItems().map((item: any) => item.href)).toEqual(expected);
    expect(adminPersonalItems().map((item) => item.href)).toEqual(expected);
  });
});
