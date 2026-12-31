/**
 * tests/unit/service-provider-add-labels.test.ts
 *
 * The four provider pages (text / media / search / plans) sit side by side in
 * the admin nav and each carries one add button in the same corner. They must
 * read the same: 「添加服务商」, with no "+" glyph in front of it. The plans page
 * used to say 「添加套餐」, which made the fourth tab look like it belonged to a
 * different product.
 *
 * The dialog titles are a separate matter — a dialog should still say what it
 * creates — so `admin.plans.new.title` exists on purpose and is asserted here
 * as well.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DICTS, translate } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

/** The label key each page-level add button renders. */
const ADD_BUTTONS = [
  ["text", "admin.providers.create", ["src", "app", "(admin)", "admin", "providers", "CreateProviderButton.tsx"]],
  ["media", "admin.mediaProviders.new", ["src", "features", "admin", "providers", "media", "CreateMediaProviderButton.tsx"]],
  ["search", "admin.searchProviders.new", ["src", "features", "admin", "providers", "search", "CreateSearchProviderButton.tsx"]],
  ["plans", "admin.plans.new", ["src", "features", "admin", "providers", "plans", "CreatePlanButton.tsx"]],
] as const;

describe("the four add-service-provider buttons read the same", () => {
  it("all four labels say 添加服务商 in Chinese", () => {
    for (const [name, key] of ADD_BUTTONS) {
      expect(translate("zh-CN", key), `${name} button label`).toBe("添加服务商");
    }
  });

  it("all four labels say Add provider in English", () => {
    for (const [name, key] of ADD_BUTTONS) {
      expect(translate("en", key), `${name} button label`).toBe("Add provider");
    }
  });

  it("each page-level button uses its own key and carries no Plus glyph", () => {
    for (const [name, key, path] of ADD_BUTTONS) {
      const source = read(...path);
      expect(source, `${name} button does not use ${key}`).toContain(`t("${key}")`);
      expect(source, `${name} button still draws a "+"`).not.toMatch(/\bPlus\b/);
    }
  });

  it("the screenshot sweep clicks the four add buttons by their current label", () => {
    // `scripts/ui-screenshots.cjs` opened these dialogs by the labels the
    // buttons used to render; renaming the buttons without it leaves four
    // scenes that silently click nothing.
    const shots = read("scripts", "ui-screenshots.cjs");
    const scenes = [
      ["admin-create-provider", "admin.providers.create"],
      ["admin-create-media", "admin.mediaProviders.new"],
      ["admin-create-search", "admin.searchProviders.new"],
      ["admin-create-plan", "admin.plans.new"],
    ] as const;

    for (const [scene, key] of scenes) {
      const line = shots.split("\n").find((l) => l.includes(`["${scene}"`));
      expect(line, `${scene} scene is missing`).toBeTruthy();
      const label = line!.match(/clickButton\(\/([^/]+)\/\)/)?.[1];
      expect(label, `${scene} does not click a button by label`).toBeTruthy();
      expect(label, `${scene} clicks a stale label`).toBe(DICTS["zh-CN"]?.[key]);
    }
  });

  it("the plans dialog title still names the thing it creates", () => {
    // The button and the dialog title are separate keys now; sharing one key is
    // what forced the button to say 「添加套餐」 in the first place.
    const source = read("src", "features", "admin", "providers", "plans", "CreatePlanButton.tsx");
    expect(source).toContain('t("admin.plans.new.title")');
    expect(DICTS["zh-CN"]?.["admin.plans.new.title"]).toBe("添加套餐");
    expect(DICTS.en?.["admin.plans.new.title"]).toBe("Add plan");
  });
});