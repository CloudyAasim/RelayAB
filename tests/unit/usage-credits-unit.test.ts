/**
 * The lifetime spend figure on /admin/usage names its unit.
 *
 * The label is 「累计消耗」 and the hint below is tokens; without the unit the
 * headline read as a bare 13,340 with no way to tell what it counted.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { translate } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

describe("admin usage lifetime spend figure", () => {
  it("appends the credits unit to the formatted number", () => {
    const page = read("src", "app", "(admin)", "admin", "usage", "page.tsx");
    expect(page).toContain(
      'value: `${formatCredits(lifetime?.creditsUsed ?? 0, locale)} ${t("usage.table.credits")}`',
    );
  });

  it("has a translated credits label in both locales", () => {
    expect(translate("zh-CN", "usage.table.credits")).toBe("积分");
    expect(translate("en", "usage.table.credits")).toBe("Credits");
  });
});
