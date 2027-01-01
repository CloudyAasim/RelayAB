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
  it("uses a compact worktop bar: 56px desktop, 48px mobile", () => {
    expect(GLOBALS).toContain("--topbar-height: 3.5rem;");
    expect(GLOBALS).toContain("--mobile-topbar-height: 3rem;");
    expect(SHELL).toContain("mx-auto flex h-12 w-full max-w-[1200px] items-center gap-2 px-3 md:h-14");
    expect(SHELL).toContain("md:h-14");
  });

  it("offers a labelled mobile tab bar, search quick jump and top-bar account", () => {
    expect(SHELL).toContain("fixed inset-x-0 bottom-0");
    expect(SHELL).toContain("md:hidden");
    expect(SHELL).toContain("nav.quickJump");
    expect(SHELL).toContain("<UserMenu username={username} displayName={displayName} role={role} />");
  });

  it("supports keyboard quick jump", () => {
    expect(SHELL).toContain('event.key.toLowerCase() === "k"');
    expect(SHELL).toContain("setCommandOpen");
  });
});
