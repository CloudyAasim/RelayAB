/**
 * The account menu in the Signal Ledger top bar.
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
  it("opens below the trigger and aligns to its end", () => {
    expect(HEADER).toContain('side="bottom" align="end" sideOffset={8}');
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

describe("the top bar and icon rail", () => {
  it("top bar is 56px and the rail uses the shared sidebar width", () => {
    expect(GLOBALS).toContain("--topbar-height: 3.5rem;");
    expect(GLOBALS).toContain("--sidebar-panel-width: 224px;");
    expect(SHELL).toContain('h-14 shrink-0 items-center');
  });

  it("offers a mobile drawer and a desktop expandable rail", () => {
    expect(SHELL).toContain("Mobile navigation drawer");
    expect(SHELL).toContain("fixed inset-0 z-50 lg:hidden");
    expect(SHELL).toContain('railExpanded ? "w-[224px]" : "w-16"');
  });

  it("supports keyboard quick jump", () => {
    expect(SHELL).toContain('event.key.toLowerCase() === "k"');
    expect(SHELL).toContain("setCommandOpen");
  });
});
