/**
 * tests/unit/admin-settings-collapse.test.ts
 *
 * The settings page folds. It is visited to change one thing, so every card
 * starts shut, its header carries the current value, and the layout is a grid
 * instead of one long column of forms.
 *
 * Two things here lose data if they regress, and both are pinned below:
 *
 *  - a folded card that unmounts its body throws away half-typed edits, so
 *    every form on this page passes `keepMounted` (`hidden`, not unmounted);
 *  - a page row whose problem only shows inside the folded fields lets a save
 *    refuse with nothing visible to explain it.
 *
 * The defaults are read from source rather than a rendered tree: these are
 * client components, and what matters is that this page keeps every card shut,
 * and that the one form it shares with `/admin/model-notes` folds on its own.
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

const COLLAPSIBLE = read("src", "components", "ui", "CollapsibleCard.tsx");
const UI_INDEX = read("src", "components", "ui", "index.ts");
const SETTINGS_PAGE = read("src", "app", "(admin)", "admin", "settings", "page.tsx");
const PAGES = read("src", "app", "(admin)", "admin", "settings", "DocsPagesForm.tsx");
const SITE = read("src", "app", "(admin)", "admin", "settings", "DocsSiteForm.tsx");
const DICT = read("src", "lib", "i18n", "dict.ts");

/** Keys the folded headers/rows needed; kept together so a rename misses one. */
const NEW_KEYS = [
  "admin.settings.notSet",
  "admin.settings.consoleFollows",
  "admin.docsSettings.pageUntitled",
  "admin.docsSettings.pageCount",
  "admin.docsSettings.pageDraftBadge",
  "admin.docsSettings.siteUnset",
];

describe("CollapsibleCard primitive", () => {
  it("is exported from the UI barrel", () => {
    expect(UI_INDEX).toMatch(/export \* from "\.\/CollapsibleCard"/);
  });

  it("announces its state to assistive tech", () => {
    expect(COLLAPSIBLE).toMatch(/aria-expanded=\{open\}/);
    expect(COLLAPSIBLE).toMatch(/aria-controls=\{open \|\| keepMounted \? contentId : undefined\}/);
  });

  it("starts shut unless told otherwise", () => {
    expect(COLLAPSIBLE).toMatch(/defaultOpen = false/);
    expect(COLLAPSIBLE).toMatch(/useState\(defaultOpen\)/);
  });

  it("keeps a form's body mounted and hides it, instead of unmounting it", () => {
    // The keepMounted branch renders children unconditionally and hides the
    // wrapper with `hidden`; the other branch only renders when open.
    expect(COLLAPSIBLE).toMatch(/hidden=\{!open\}/);
    expect(COLLAPSIBLE).toMatch(/keepMounted \? \(/);
  });
});

describe("settings page layout", () => {
  it("folds every card: nothing on this page opens by default", () => {
    // No card here is somebody's main content, so none may be forced open.
    expect(SETTINGS_PAGE).not.toMatch(/defaultOpen=\{?true\}?/);
  });

  it("opens the documentation card shut, like everything else here", () => {
    // One explicit opt-out left, for the site copy; the pages list that used to
    // sit beside it is gone from this page.
    const shut = SETTINGS_PAGE.match(/defaultOpen=\{false\}/g) ?? [];
    expect(shut.length).toBe(1);
  });

  it("uses a responsive grid instead of a narrow single column", () => {
    expect(SETTINGS_PAGE).toMatch(/lg:grid-cols-2/);
    expect(SETTINGS_PAGE).not.toMatch(/max-w-2xl/);
  });

  it("keeps the form state of folded URL cards", () => {
    // Both SettingsForm cards hold their own input state.
    const cards = SETTINGS_PAGE.match(/<CollapsibleCard[\s\S]*?>/g) ?? [];
    const urlCards = cards.filter((c) => c.includes("keepMounted"));
    expect(urlCards.length).toBe(2);
  });
});

describe("DocsPagesForm folding", () => {
  it("opens inside the parameter-guide tab, without a second card click", () => {
    // The guide view is already an explicit choice; its one card must show the
    // editor immediately while keeping its own independent save.
    expect(PAGES).toMatch(/<CollapsibleCard[\s\S]*?defaultOpen[\s\S]*?keepMounted/);
  });

  it("keeps its own form state when folded", () => {
    expect(PAGES).toMatch(/<CollapsibleCard[\s\S]*?keepMounted/);
  });

  it("only auto-opens the row that was just added", () => {
    // Every stored page starts folded; the added row is the only one created
    // open. The trailing comma keeps the prose comment out of the count.
    expect(PAGES).toMatch(/order: pages\.length,\s*open: true/);
    expect((PAGES.match(/open: true\b/g) ?? []).length).toBe(1);
  });

  it("shows a refused row's reason while it is shut", () => {
    // The problem line sits outside the `isOpen &&` block.
    const foldedBody = PAGES.slice(PAGES.indexOf("{isOpen && ("));
    const problemBlock = PAGES.slice(0, PAGES.indexOf("{isOpen && ("));
    expect(problemBlock).toMatch(/\{problem && \(/);
    expect(foldedBody).toContain("page-body-");
  });

  it("keeps the body editor when a row is open", () => {
    expect(PAGES).toMatch(/rows=\{10\}/);
    expect(PAGES).toMatch(/aria-expanded=\{isOpen\}/);
  });
});

describe("DocsSiteForm folding", () => {
  it("starts shut when embedded, and keeps its form state", () => {
    expect(SITE).toMatch(/defaultOpen = false/);
    expect(SITE).toMatch(/<CollapsibleCard[\s\S]*?keepMounted/);
  });
});

describe("folded-header vocabulary", () => {
  it.each(NEW_KEYS)("resolves %s in every locale", (key) => {
    for (const locale of locales) {
      expect(tIn(locale)(key)).not.toBe(key);
    }
  });

  it("interpolates the page count", () => {
    expect(tIn("zh-CN")("admin.docsSettings.pageCount", { n: 3 })).toContain("3");
    expect(tIn("en")("admin.docsSettings.pageCount", { n: 3 })).toContain("3");
  });

  it("defines each new key in both dictionaries, and nowhere twice", () => {
    for (const key of NEW_KEYS) {
      const occurrences = DICT.split(`"${key}"`).length - 1;
      expect(occurrences, key).toBe(2);
    }
  });
});
