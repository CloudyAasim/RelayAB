/**
 * tests/unit/admin-create-buttons-no-plus.test.ts
 *
 * Every page-level create button in the admin section sits in the same corner
 * of its page and reads as a word, not a glyph plus a word. The four provider
 * pages were fixed first (see `service-provider-add-labels.test.ts`); the
 * announcements page was the last one still drawing a "+", which made it the
 * only button of the eight that looked different.
 *
 * The rule is scoped to `Create*Button.tsx` on purpose: the "+" inside a form
 * (adding a row of upstreams in `PlanForm`) is a different affordance and
 * stays.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const ADMIN = join(ROOT, "src", "app", "(admin)", "admin");
const ADMIN_FEATURES = join(ROOT, "src", "features", "admin");

/** `<dir>/Create<Name>Button.tsx` for every admin page, including nested features. */
function createButtons(): { name: string; source: string }[] {
  const out: { name: string; source: string }[] = [];
  function walk(dir: string, prefix: string): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, name);
      } else if (/^Create\w*Button\.tsx$/.test(entry.name)) {
        out.push({ name, source: readFileSync(full, "utf-8") });
      }
    }
  }
  walk(ADMIN, "app");
  walk(ADMIN_FEATURES, "features");
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

describe("admin page-level create buttons carry no plus glyph", () => {
  it("finds the buttons it is meant to police", () => {
    // A renamed file would otherwise leave this suite passing over nothing.
    expect(createButtons().length).toBeGreaterThanOrEqual(8);
  });

  it("none of them imports the Plus icon or draws one", () => {
    for (const { name, source } of createButtons()) {
      expect(source, `${name} imports the Plus icon`).not.toMatch(
        /import\s*\{[^}]*\bPlus\b[^}]*\}\s*from\s*["']lucide-react["']/,
      );
      expect(source, `${name} draws a "+"`).not.toMatch(/<Plus\b/);
    }
  });

  it("each one renders its label as text, not an icon-only button", () => {
    for (const { name, source } of createButtons()) {
      expect(source, `${name} has no translated label`).toMatch(
        /\{t\("[^"]+"\)\}/,
      );
    }
  });
});
