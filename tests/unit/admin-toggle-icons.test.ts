/**
 * tests/unit/admin-toggle-icons.test.ts
 *
 * The enable/disable control used to be an icon-only Power button in the row
 * actions: one glyph that meant "turn it on" in one row and "turn it off" in
 * the next, the difference living only in a tooltip. A reader glancing at the
 * row could not tell which opposite action the button would do.
 *
 * The control is now a real state-driven switch in the detail frame
 * (ProviderEnableSwitch): its position shows on/off at a glance, it follows the
 * refreshed prop, and it carries an accessible name. The duplicate Power toggle
 * is gone from the row actions. This file pins that, because a control that
 * means two things is a thing nobody notices is wrong.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();

function read(...parts: string[]): string {
  return readFileSync(join(ROOT, ...parts), "utf8");
}

const SWITCH = read("src", "components", "shared", "ProviderEnableSwitch.tsx");
const SEARCH_DETAIL = read("src", "features", "admin", "providers", "search", "SearchProviderDetail.tsx");
const MEDIA_DETAIL = read("src", "features", "admin", "providers", "media", "MediaProviderDetail.tsx");
const SEARCH_ACTIONS = read("src", "features", "admin", "providers", "search", "SearchProviderActions.tsx");
const MEDIA_ACTIONS = read("src", "features", "admin", "providers", "media", "MediaProviderActions.tsx");

describe("the enable/disable control is readable without hovering it", () => {
  it("is a state-driven switch, not a constant glyph", () => {
    expect(SWITCH).toContain("<Switch");
    expect(SWITCH).toContain("checked={on}");
    // The position follows the server truth after a refresh, not just first paint.
    expect(SWITCH).toContain("useEffect(() => setOn(enabled), [enabled]);");
    // An accessible name: a control with no label is announced as nothing.
    expect(SWITCH).toContain("aria-label=");
  });

  it("search and media details both render the shared switch for their kind", () => {
    expect(SEARCH_DETAIL).toContain("<ProviderEnableSwitch");
    expect(SEARCH_DETAIL).toContain('kind="search"');
    expect(MEDIA_DETAIL).toContain("<ProviderEnableSwitch");
    expect(MEDIA_DETAIL).toContain('kind="media"');
  });

  it("the row actions no longer carry a duplicate Power toggle", () => {
    expect(SEARCH_ACTIONS).not.toContain("PowerOff");
    expect(MEDIA_ACTIONS).not.toContain("PowerOff");
  });
});