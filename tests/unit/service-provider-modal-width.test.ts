/**
 * tests/unit/service-provider-modal-width.test.ts
 *
 * The four "add service provider" dialogs open the same kind of form and sit
 * side by side in the admin nav, so they must not differ in width. The
 * text-provider one used to be `extraWide` (max-w-5xl) and towered over the
 * others; its edit dialog is `wide`, so create has to match it as well.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

/** The opening `<ModalContent ...>` tag, tolerating `>` inside `={...}` expressions. */
function modalTag(source: string): string {
  const start = source.indexOf("<ModalContent");
  expect(start, "no <ModalContent in this file").toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = start + "<ModalContent".length; i < source.length; i++) {
    const ch = source[i];
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (ch === ">" && depth === 0) return source.slice(start, i + 1);
  }
  throw new Error("unterminated <ModalContent tag");
}

const ADD_DIALOGS = [
  ["text", "src", "app", "(admin)", "admin", "providers", "CreateProviderButton.tsx"],
  ["media", "src", "features", "admin", "providers", "media", "CreateMediaProviderButton.tsx"],
  ["plans", "src", "features", "admin", "providers", "plans", "CreatePlanButton.tsx"],
  ["search", "src", "features", "admin", "providers", "search", "CreateSearchProviderButton.tsx"],
] as const;

describe("the four add-service-provider dialogs share one width", () => {
  it("all of them are wide, none of them is extra wide", () => {
    for (const [name, ...path] of ADD_DIALOGS) {
      const tag = modalTag(read(...path));
      expect(tag, `${name} dialog is not wide`).toMatch(/\swide\b/);
      expect(tag, `${name} dialog uses a removed extraWide`).not.toContain("extraWide");
    }
  });

  it("the text provider create and edit dialogs agree", () => {
    const create = modalTag(read("src", "app", "(admin)", "admin", "providers", "CreateProviderButton.tsx"));
    const edit = modalTag(read("src", "app", "(admin)", "admin", "providers", "ProviderActions.tsx"));
    expect(edit, "the edit dialog is not wide").toMatch(/\swide\b/);
    const width = (tag: string) => (/\swide\b/.test(tag) ? "wide" : "default");
    expect(width(create)).toBe(width(edit));
  });
});