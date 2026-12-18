/**
 * tests/unit/user-ui-consistency.test.ts
 *
 * The user-facing screens follow the same layout language the admin screens
 * were cleaned up to: one consistent card rhythm, no box inside a card, one
 * page header carrying the page's controls, and no filler subtitle that says
 * what the title already said.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf8");

describe("user dashboard settings", () => {
  const page = read("src", "app", "(user)", "dashboard", "settings", "page.tsx");

  it("lays its cards out as the same two-column grid the admin settings use", () => {
    expect(page).toContain("grid items-start gap-4 lg:grid-cols-2");
    expect(page).not.toContain("space-y-6");
  });

  it("keeps the site information card that surfaces the operator's brand", () => {
    expect(page).toContain('t("settings.site.title")');
    expect(page).toContain("brand.description");
    expect(page).toContain("brand.supportContact");
  });
});

describe("plans page", () => {
  const page = read("src", "app", "(user)", "dashboard", "plans", "page.tsx");
  const card = read("src", "app", "(user)", "dashboard", "plans", "PlanCard.tsx");

  it("puts the range switch in the page header instead of a card of its own", () => {
    expect(page).toMatch(/<SectionPageLayout\.Actions>[\s\S]{0,900}?<UsageViewTabs/);
    expect(page).not.toMatch(/<Card[^>]*>\s*<UsageViewTabs/);
    // The empty state is still the page's own, not hidden behind the picker.
    expect(page).toContain("<EmptyState");
  });

  it("uses flat sections inside the plan card rather than boxes in a box", () => {
    expect(card).not.toContain("rounded-md border border-border bg-muted/20");
    expect(card).toMatch(/border-t border-border pt-4/);
    // The nested key table still scrolls instead of squeezing columns.
    expect(card).toContain("overflow-x-auto");
  });
});

describe("models workspace", () => {
  const workspace = read(
    "src",
    "app",
    "(user)",
    "dashboard",
    "models",
    "ModelsWorkspace.tsx",
  );

  it("switches tabs with the same segmented control as the docs panel", () => {
    expect(workspace).toMatch(/role="tablist"[\s\S]{0,120}rounded-lg bg-muted p-1/);
    expect(workspace).toContain("bg-card font-medium text-foreground shadow-sm");
    // The old underline strip read like a second page header inside the card.
    expect(workspace).not.toContain("border-b-2 border-primary");
  });
});

describe("announcement detail", () => {
  const detail = read(
    "src",
    "app",
    "(user)",
    "dashboard",
    "announcements",
    "[id]",
    "page.tsx",
  );

  it("does not repeat the title with a filler description", () => {
    expect(detail).not.toContain('t("announcements.detail.description")');
    expect(detail).toContain("announcement.body");
  });
});
