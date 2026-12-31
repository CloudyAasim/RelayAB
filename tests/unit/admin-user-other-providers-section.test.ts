/**
 * "其它服务商" (local plans) are access grants just like subscription plans, but
 * they are a different thing to an operator. The account/group configuration
 * forms therefore list them in their own section instead of mixing them into
 * the subscription-plan checklist.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { translate } from "@/lib/i18n/dict";

const read = (...p: string[]) => readFileSync(join(process.cwd(), ...p), "utf-8");

describe("其它服务商 are a separate section from 套餐", () => {
  it("renders the canonical accounts users route as a real feature page", () => {
    const route = read("src", "app", "(admin)", "admin", "accounts", "users", "page.tsx");
    const config = read("next.config.mjs");
    expect(route).toContain('import { UsersPage } from "@/features/admin/users"');
    expect(config).toContain('source: "/admin/users", destination: "/admin/accounts/users", permanent: true');
    expect(config).not.toContain('{ source: "/admin/accounts/users", destination: "/admin/users" }');
  });

  for (const [file, parts] of [
    ["UserConfig.tsx", ["src", "features", "admin", "users", "UserConfig.tsx"]],
    ["GroupForm.tsx", ["src", "features", "admin", "groups", "GroupForm.tsx"]],
  ] as const) {
    it(`${file} splits local plans from subscription plans`, () => {
      const src = read(...parts);
      expect(src).toContain('plan.kind === "local"');
      expect(src).toContain('plan.kind !== "local"');
      expect(src).toContain("admin.users.allocation.othersTitle");
      expect(src).toContain("admin.users.allocation.noOthersConfigured");
      expect(src).toContain("otherProviders.map");
      expect(src).toContain("subscriptionPlans.map");
      // The subscription checklist must not list every plan again.
      expect(src).not.toMatch(/options=\{plans\.map/);
      // Both sections have their own select-all control.
      expect(src).toContain("togglePlanGroup");
      expect((src.match(/admin\.users\.allocation\.selectAll/g) ?? []).length).toBe(2);
      expect(src).toContain("allSubscriptionPlansSelected");
      expect(src).toContain("allOtherProvidersSelected");
      // Selecting every entry hides the concrete list, like the model and
      // search "all" toggles do; the section header keeps the way back.
      expect(src).toContain("allSubscriptionPlansSelected ? null");
      expect(src).toContain("allOtherProvidersSelected ? null");
    });
  }

  it("labels exist in both languages", () => {
    expect(translate("zh-CN", "admin.users.allocation.othersTitle")).toBe("可访问的其它服务商");
    expect(translate("zh-CN", "admin.users.allocation.noOthersConfigured")).toBe("无其它服务商");
    expect(translate("en", "admin.users.allocation.othersTitle")).toBe("Other providers access");
    expect(translate("en", "admin.users.allocation.noOthersConfigured")).toBe("No other providers");
    expect(translate("zh-CN", "admin.users.allocation.selectAll")).toBe("全选");
    expect(translate("en", "admin.users.allocation.selectAll")).toBe("Select all");
  });
});
