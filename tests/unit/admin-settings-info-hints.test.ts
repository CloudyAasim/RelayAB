/**
 * The settings forms keep explanatory copy on demand: labels carry an (!)
 * hint instead of printing grey sentences under every field.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { translate } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

const REALTIME = read("src", "app", "(admin)", "admin", "settings", "RealtimeSettingsForm.tsx");
const SITE = read("src", "app", "(admin)", "admin", "settings", "DocsSiteForm.tsx");
const ICONS = read("src", "app", "(admin)", "admin", "settings", "SiteIconsForm.tsx");
const SWITCH = read("src", "components", "ui", "Switch.tsx");

describe("admin system settings: explanations live in (!) hints", () => {
  it("SwitchField can carry a label hint and renders InfoHint", () => {
    expect(SWITCH).toContain("labelHint");
    expect(SWITCH).toContain("<InfoHint");
  });

  it("Realtime hints are labels hints and audio-model hints are gone", () => {
    expect(REALTIME).toContain('labelHint={t("admin.settings.realtimeEnabledHint")}');
    expect(REALTIME).toContain('labelHint={t("admin.settings.realtimeDefaultModelHint")}');
    expect(REALTIME).not.toContain("admin.settings.realtimeDefaultAudioHint");
    expect(REALTIME).not.toContain('description={t("admin.settings.realtimeEnabledHint")}');
    expect(translate("zh-CN", "admin.settings.realtimeEnabledHint")).toBe(
      "网关兜底的 Realtime 机制，此选项不影响已配置的 Realtime。",
    );
    expect(translate("en", "admin.settings.realtimeEnabledHint")).toMatch(
      /does not affect configured Realtime/i,
    );
  });

  it("site fields move their hints beside the labels", () => {
    for (const key of [
      "admin.docsSettings.siteNameHint",
      "admin.docsSettings.supportContactHint",
      "admin.docsSettings.publicCatalogHint",
    ]) {
      expect(SITE).toContain(`labelHint={t("${key}")}`);
      expect(SITE).not.toContain(`hint={t("${key}")}`);
      expect(SITE).not.toContain(`description={t("${key}")}`);
    }
    expect(translate("zh-CN", "admin.docsSettings.publicCatalogHint")).toBe(
      "未登录的人也能看到有哪些模型、上下文和价格。",
    );
  });

  it("site icons drop the long intro and use (!) beside each kind", () => {
    expect(ICONS).not.toContain("admin.docsSettings.icons.desc");
    expect(ICONS).toContain("<InfoHint");
    expect(translate("zh-CN", "admin.docsSettings.icons.appHint")).toBe("用于界面品牌位置");
    expect(translate("zh-CN", "admin.docsSettings.icons.faviconHint")).toBe(
      "用于浏览器标签与收藏夹",
    );
    expect(translate("en", "admin.docsSettings.icons.appHint")).toBe("Used for interface branding");
    expect(translate("en", "admin.docsSettings.icons.faviconHint")).toBe(
      "Used for browser tabs and bookmarks",
    );
  });

  it("removed keys are absent from both dictionaries", () => {
    expect(translate("zh-CN", "admin.settings.realtimeDefaultAudioHint")).toBe(
      "admin.settings.realtimeDefaultAudioHint",
    );
    expect(translate("zh-CN", "admin.docsSettings.icons.desc")).toBe(
      "admin.docsSettings.icons.desc",
    );
  });
});
