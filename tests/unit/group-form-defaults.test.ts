/**
 * tests/unit/group-form-defaults.test.ts
 *
 * The admin group form must never open a group by accident.
 *
 * A group's scope has three states, and only two are visible as checkboxes:
 *
 *   `null`  — unrestricted: every model / every search service.
 *   `[]`    — nothing at all.
 *   absent  — "no answer", which on create means `[]` (see db/groups.ts).
 *
 * The bug this file pins down lived in the form: a new group (`group === null`)
 * was treated like a group whose scope was `null`, so both "all" toggles came
 * up ticked and an admin who merely typed a name created a group that reached
 * the whole catalogue. The db layer then made it worse by defaulting an absent
 * field to `null` as well, so even a hand-rolled POST without any scope opened
 * everything.
 *
 * The db half of that contract is behavioural and lives in
 * `user-groups.test.ts`; this file only guards the form's initial values and
 * its submit payload, which no component test can reach without a DOM.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

const form = () => read("src", "app", "(admin)", "admin", "groups", "GroupForm.tsx");

describe("group form defaults", () => {
  it("starts a new group at 'none', not 'everything'", () => {
    // `group ? ... : false` — when there is no group yet, the toggle is off.
    // The old `group?.allowedModels == null` read `undefined == null` as true.
    expect(form()).toContain(
      "useState(group ? group.allowedModels == null : false)",
    );
    expect(form()).toContain(
      "group ? group.allowedSearchProviders == null : false",
    );
    expect(form()).not.toMatch(/group\?\.allowedModels\s*==\s*null/);
    expect(form()).not.toMatch(/group\?\.allowedSearchProviders\s*==\s*null/);
  });

  it("sends 'all' as null and a real list otherwise", () => {
    // Only a ticked toggle may produce `null`. An unticked one produces the
    // selection — which is `[]` when the admin picked nothing, and `[]` is a
    // real answer: this group may reach nothing.
    expect(form()).toContain(
      "allowedModels: allModels ? null : Array.from(selectedModels)",
    );
    expect(form()).toContain(
      "allowedSearchProviders: allSearch ? null : Array.from(selectedSearch)",
    );
  });
});