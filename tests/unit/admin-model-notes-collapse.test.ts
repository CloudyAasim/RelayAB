/**
 * tests/unit/admin-model-notes-collapse.test.ts
 *
 * `/admin/model-notes` folds like the settings page does. It is a list of every
 * model the deployment serves, each with eleven fields, and the operator's
 * question is almost always about one of them.
 *
 * Three things lose data or strand the operator if they regress, and all three
 * are pinned below:
 *
 *  - a folded section that unmounts its body throws away half-typed edits, so
 *    the form passes `keepMounted`;
 *  - a row whose problem only shows inside the folded fields lets the save
 *    refuse with nothing visible to explain it;
 *  - a save button that scrolls away on a long list is a save button nobody
 *    finds, so the bar is sticky.
 *
 * Read from source rather than a rendered tree, like the settings-page test:
 * these are client components and what matters is the contract they keep.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { translate, type Locale } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf-8");

const tIn = (locale: Locale) => (key: string, vars?: Record<string, string | number>) =>
  translate(locale, key, vars);
const locales: Locale[] = ["zh-CN", "en"];

const FORM = read("src", "app", "(admin)", "admin", "model-notes", "ModelConfigForm.tsx");
const PAGE = read("src", "app", "(admin)", "admin", "model-notes", "page.tsx");
const DICT = read("src", "lib", "i18n", "dict.ts");

/** Keys the folded headers, the group headings and the toolbar needed. */
const NEW_KEYS = [
  "admin.modelConfig.showing",
  "admin.modelConfig.expandAll",
  "admin.modelConfig.collapseAll",
  "admin.modelConfig.group.identity",
  "admin.modelConfig.group.gateway",
  "admin.modelConfig.group.pricing",
  "admin.modelConfig.group.docs",
];

describe("model-notes section folding", () => {
  it("uses the shared card instead of its own header", () => {
    expect(FORM).toMatch(/<CollapsibleCard[\s\S]*?keepMounted/);
    expect(FORM).toMatch(/title=\{t\("admin\.modelConfig\.title"\)\}/);
    expect(FORM).toMatch(/meta=\{t\("admin\.modelConfig\.summary"/);
  });

  it("is open where it is the page content", () => {
    expect(FORM).toMatch(/defaultOpen = true/);
    expect(FORM).toMatch(/defaultOpen=\{defaultOpen\}/);
  });

  it("keeps its form state when folded", () => {
    expect(FORM).toMatch(/<CollapsibleCard[\s\S]*?keepMounted/);
  });

  it("folds every row, and says so to assistive tech", () => {
    expect(FORM).toMatch(/useState<Set<string>>\(new Set\(\)\)/);
    expect(FORM).toMatch(/aria-expanded=\{isOpen\}/);
    expect(FORM).toMatch(/aria-controls=\{isOpen \? `mc-fields-\$\{key\}` : undefined\}/);
    expect(FORM).toMatch(/from "lucide-react"/);
  });

  it("shows a refused row's reason while it is shut", () => {
    // The problem line sits outside the `isOpen &&` block.
    const problemAt = FORM.indexOf("{problem && (");
    const bodyAt = FORM.indexOf("{isOpen && (");
    expect(problemAt).toBeGreaterThan(-1);
    expect(bodyAt).toBeGreaterThan(problemAt);
  });

  it("keeps the save bar reachable on a long list", () => {
    expect(FORM).toMatch(/sticky bottom-0 z-10/);
    expect(FORM).toMatch(/disabled=\{busy \|\| !ok\}/);
  });

  it("can expand and collapse the whole filtered list", () => {
    expect(FORM).toMatch(/const expandAll = \(\) => setOpen\(new Set\(visibleKeys\)\)/);
    expect(FORM).toMatch(/const collapseAll = \(\) => setOpen\(new Set\(\)\)/);
    expect(FORM).toMatch(/onClick=\{expandAll\}/);
    expect(FORM).toMatch(/onClick=\{collapseAll\}/);
  });

  it("groups an open row instead of stacking eleven fields", () => {
    for (const key of NEW_KEYS.filter((k) => k.includes(".group."))) {
      expect(FORM).toContain(`t("${key}")`);
    }
  });

  it("shows media rows as facts, with no editable pricing", () => {
    expect(FORM).toMatch(/t\("admin\.modelConfig\.mediaReadonly"/);
    expect(FORM).toMatch(/\{row\.gatewayEditable && \(\s*<Group title=\{t\("admin\.modelConfig\.group\.pricing"\)\}/);
  });
});

describe("model-notes page layout", () => {
  it("renders two sibling keep-mounted views through the tab switch", () => {
    expect(PAGE).toContain("<ModelNotesViews");
    expect(PAGE).toContain("config={<ModelConfigForm rows={rows} />}");
    expect(PAGE).toContain("guide={<DocsPagesForm initial={docPages} />}");
    expect(PAGE).not.toMatch(/space-y-6/);
  });

  it("guide editor opens by default; the switch never clicks it programmatically", () => {
    const views = read("src", "app", "(admin)", "admin", "model-notes", "ModelNotesViews.tsx");
    const guide = read("src", "app", "(admin)", "admin", "settings", "DocsPagesForm.tsx");
    expect(guide).toMatch(/defaultOpen/);
    expect(views).not.toContain(".click()");
    expect(views).not.toContain('button[aria-expanded="false"]');
    expect(views).toContain('hidden={view !== "config"}');
    expect(views).toContain('hidden={view !== "guide"}');
  });
});

describe("folded-header vocabulary", () => {
  it.each(NEW_KEYS)("resolves %s in every locale", (key) => {
    for (const locale of locales) {
      expect(tIn(locale)(key)).not.toBe(key);
    }
  });

  it("interpolates the visible count", () => {
    expect(tIn("zh-CN")("admin.modelConfig.showing", { shown: 2, total: 9 })).toContain("2");
    expect(tIn("en")("admin.modelConfig.showing", { shown: 2, total: 9 })).toContain("9");
  });

  it("interpolates the number of refused rows", () => {
    expect(tIn("zh-CN")("admin.modelConfig.fixFirst", { n: 3 })).toContain("3");
    expect(tIn("en")("admin.modelConfig.fixFirst", { n: 3 })).toContain("3");
  });

  it("defines each new key in both dictionaries, and nowhere twice", () => {
    for (const key of NEW_KEYS) {
      const occurrences = DICT.split(`"${key}"`).length - 1;
      expect(occurrences, key).toBe(2);
    }
  });

  it("no longer carries the old per-row toggle wording", () => {
    expect(DICT).not.toMatch(/"admin\.modelConfig\.(collapse|expand)"/);
  });
});
