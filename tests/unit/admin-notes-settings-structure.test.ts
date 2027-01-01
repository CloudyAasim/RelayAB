/**
 * tests/unit/admin-notes-settings-structure.test.ts
 *
 * Model notes splits into two sibling keep-mounted views with independent
 * saves; the model toolbar keeps filter/expand/counts together and hides
 * invalid actions on an empty result. Settings groups the two domains and the
 * site profile by task, names its inputs, clears stale success on edit and
 * keeps failure retryable.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");
const notesPage = read("src", "app", "(admin)", "admin", "model-notes", "page.tsx");
const views = read("src", "app", "(admin)", "admin", "model-notes", "ModelNotesViews.tsx");
const config = read("src", "app", "(admin)", "admin", "model-notes", "ModelConfigForm.tsx");
const settingsPage = read("src", "app", "(admin)", "admin", "settings", "page.tsx");
const urlForm = read("src", "app", "(admin)", "admin", "settings", "SettingsForm.tsx");
const siteForm = read("src", "app", "(admin)", "admin", "settings", "DocsSiteForm.tsx");
const save = read("src", "components", "admin", "useSettingsSave.ts");
const dict = read("src", "lib", "i18n", "dict.ts");

describe("model notes: two sibling views, drafts survive switching", () => {
  it("page mounts config and guide as siblings through the view switch", () => {
    expect(notesPage).toContain("<ModelNotesViews");
    expect(notesPage).toContain("config={<ModelConfigForm rows={rows} />}");
    expect(notesPage).toContain("guide={<DocsPagesForm initial={docPages} />}");
  });
  it("both views stay mounted; the inactive one is hidden, not unmounted", () => {
    expect(views).toContain('role="tablist"');
    expect(views).toContain('hidden={view !== "config"}');
    expect(views).toContain('hidden={view !== "guide"}');
    expect(views).not.toContain(".click()");
  });
  it("filter, expand and counts share one toolbar; empty result hides invalid actions", () => {
    expect(config).toContain('label={t("admin.docsSettings.filter")}');
    expect(config).toContain("admin.modelConfig.expandAll");
    expect(config).toContain("admin.modelConfig.summary");
    expect(config).toContain("{visible.length > 0 && (");
    expect(config).toContain("admin.modelNotes.noMatch");
  });
  it("the two saves stay independent endpoints", () => {
    expect(config).toContain("adminApi.modelConfig.update");
    expect(siteForm).toContain("docsSitePayload");
  });
});

describe("settings: domains and site grouped by task, honest feedback", () => {
  it("groups the two domains and the site profile under labelled sections", () => {
    expect(settingsPage).toContain('aria-label={t("admin.settings.domains")}');
    expect(settingsPage).toContain('aria-label={t("admin.settings.site")}');
    expect(settingsPage).toContain('{currentUrl || t("admin.settings.notSet")}');
    expect(settingsPage).not.toContain("<CollapsibleCard");
    expect((settingsPage.match(/<SettingsForm/g) ?? []).length).toBe(2);
    expect(settingsPage).toContain("<DocsSiteForm");
  });
  it("URL inputs carry an accessible name and clear stale success on edit", () => {
    expect(urlForm).toContain('label={field === "consoleUrl" ? t("admin.settings.consoleUrl") : t("admin.settings.publicUrl")}');
    expect(urlForm).toContain("setSuccess(false);");
  });
  it("site edits clear the old success; failure stays retryable", () => {
    expect(save).toContain("const reset = useCallback(() => {");
    expect(save).toContain("generation.current += 1;");
    expect(save).toContain("return { save, busy, message, reset };");
    expect(siteForm).toContain("reset();");
    expect(siteForm).toContain("disabled={busy}");
  });
  it("nav / section keys exist in both locales", () => {
    for (const k of ["admin.modelNotes.tab.config", "admin.modelNotes.tab.guide", "admin.settings.domains", "admin.settings.site", "nav.group.primary"]) {
      expect(dict.split(`"${k}":`).length - 1, k).toBe(2);
    }
  });
});

describe("production QA: mobile meta readable, 40px tabs, guide opens on switch", () => {
  const card = read("src", "components", "ui", "CollapsibleCard.tsx");
  const views = read("src", "app", "(admin)", "admin", "model-notes", "ModelNotesViews.tsx");
  it("CollapsibleCard meta is opt-in readable on phones without overflowing", () => {
    expect(card).toContain("mobileMeta?: boolean;");
    expect(card).toContain('"min-w-0 flex-1 truncate text-xs text-muted-foreground sm:max-w-[40%] sm:flex-none"');
    expect(card).toContain("mobileMeta?: boolean;");
    expect(settingsPage).toContain("break-all text-xs text-muted-foreground");
    expect(siteForm).not.toContain("<CollapsibleCard");
  });
  it("view tabs are >=40px, labelled panels, arrow-key switching, no auto-click", () => {
    expect(views).toContain("min-h-10 rounded-md px-3 py-1.5 text-sm");
    expect(views).toContain('role="tabpanel"');
    expect(views).toContain("aria-controls=");
    expect(views).toContain("mn-panel-");
    expect(views).toContain('aria-labelledby="mn-tab-guide"');
    expect(views).toContain('event.key === "ArrowRight"');
    expect(views).not.toContain('.click()');
    expect(views).not.toContain('button[aria-expanded="false"]');
  });
  it("publicCatalog toggle clears stale success like the text inputs", () => {
    expect(siteForm).toContain("onCheckedChange={(next) => {");
    expect(siteForm).toContain("setPublicCatalog(next);");
  });
});

describe("stale-success guard: edits during a save never report old success", () => {
  const hook = read("src", "components", "admin", "useSettingsSave.ts");
  const model = read("src", "app", "(admin)", "admin", "model-notes", "ModelConfigForm.tsx");
  it("settings save captures a generation and reset bumps it", () => {
    expect(hook).toContain("const gen = generation.current;");
    expect(hook).toContain("if (generation.current === gen) setMessage({ ok: true");
    expect(hook).toContain("generation.current += 1;");
  });
  it("URL form clears success on edit and guards the in-flight resolve", () => {
    expect(urlForm).toContain("generation.current += 1;");
    expect(urlForm).toContain("if (generation.current === gen) setSuccess(true);");
  });
  it("model editor clears message on row edit and guards the in-flight resolve", () => {
    expect(model).toContain("generation.current += 1;");
    expect(model).toContain("if (generation.current === gen) setMessage({ text: t(\"common.success\"), ok: true });");
  });
});
