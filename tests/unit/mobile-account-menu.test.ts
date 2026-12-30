/**
 * Console shell: account menu and full-height sidebar navigation.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (...parts: string[]): string => readFileSync(join(ROOT, ...parts), "utf-8");

const HEADER = read("src", "components", "layouts", "AppHeader.tsx");
const SHELL = read("src", "components", "layouts", "AuthenticatedLayout.tsx");
const GLOBALS = read("src", "app", "globals.css");

describe("the account menu", () => {
  it("opens upward from the sidebar footer and aligns to its start", () => {
    expect(HEADER).toContain('side={variant === "panel" ? "top" : "bottom"}');
    expect(HEADER).toContain('align={variant === "panel" ? "start" : "end"}');
  });

  it("keeps appearance controls in one place", () => {
    expect(HEADER).toContain("ThemeToggle");
    expect(HEADER).toContain("LocaleSwitcher");
    expect(HEADER).toContain("logoutAction");
  });

  it("does not duplicate the sidebar settings entry", () => {
    expect(HEADER).not.toContain("/dashboard/settings");
  });
});

describe("the console shell", () => {
  it("uses a full-height 232px sidebar and 48px content bar", () => {
    expect(GLOBALS).toContain("--sidebar-panel-width: 232px;");
    expect(GLOBALS).toContain("--topbar-height: 3rem;");
    expect(SHELL).toContain("sticky top-0 hidden h-screen w-[232px]");
    expect(SHELL).toContain("h-12 shrink-0 items-center");
  });

  it("offers a mobile drawer, search quick jump and account footer", () => {
    expect(SHELL).toContain("fixed inset-0 z-50 lg:hidden");
    expect(SHELL).toContain("nav.quickJump");
    expect(SHELL).toContain('<UserMenu username={username} displayName={displayName} role={role} variant="panel" />');
  });

  it("supports keyboard quick jump", () => {
    expect(SHELL).toContain('event.key.toLowerCase() === "k"');
    expect(SHELL).toContain("setCommandOpen");
  });
});
