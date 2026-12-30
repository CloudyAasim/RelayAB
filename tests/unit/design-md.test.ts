/**
 * tests/unit/design-md.test.ts
 *
 * DESIGN.md is the machine-readable frontend contract. Keep the required
 * nine sections, the five semantic colour tokens, the four type roles, the
 * seven spacing steps, and the forbidden patterns present so agents and
 * reviewers read the same rules.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DESIGN = readFileSync(join(process.cwd(), "DESIGN.md"), "utf-8");

describe("DESIGN.md", () => {
  it("has the nine required sections in order", () => {
    const headings = [
      "## Visual Theme & Mood",
      "## Color Palette",
      "## Typography",
      "## Component Styling",
      "## Layout & Spacing",
      "## Depth & Shadow System",
      "## Design Guidelines & Anti-patterns",
      "## Responsive Behavior",
      "## Agent Prompt References",
    ];
    let last = -1;
    for (const heading of headings) {
      const at = DESIGN.indexOf(heading);
      expect(at, `${heading} is missing`).toBeGreaterThan(-1);
      expect(at, `${heading} is out of order`).toBeGreaterThan(last);
      last = at;
    }
  });

  it("defines the five semantic colours and one accent", () => {
    for (const token of ["background", "surface", "primary-text", "muted-text", "accent"]) {
      expect(DESIGN, `${token} is missing`).toContain(`\`${token}\``);
    }
    expect(DESIGN).toContain("#3F5A00");
    expect(DESIGN).toContain("#C8F26A");
    expect(DESIGN).not.toMatch(/accent-2|secondary-accent/);
  });

  it("defines four type roles and at most two font families", () => {
    for (const role of ["display", "headline", "body", "caption"]) {
      expect(DESIGN, `${role} is missing`).toContain(`- **${role}**`);
    }
    expect(DESIGN).toContain("Font Families (max 2)");
    expect(DESIGN).not.toContain("Font Families (max 3)");
  });

  it("defines all seven spacing steps and no space-7", () => {
    for (const step of ["space-1", "space-2", "space-3", "space-4", "space-5", "space-6", "space-8"]) {
      expect(DESIGN, `${step} is missing`).toContain(`\`${step}\``);
    }
    expect(DESIGN).not.toContain("`space-7`");
  });

  it("lists at least four hard constraints and five forbidden patterns", () => {
    const constraints = DESIGN.split("### UI Hard Constraints")[1].split("### Anti-patterns")[0];
    expect(constraints.match(/^- /gm)?.length ?? 0).toBeGreaterThanOrEqual(4);
    for (const pattern of [
      "floating-badge",
      "generic-card-layout",
      "dashboard-grid-as-homepage",
      "competing-ctas",
      "color-only-differentiation",
      "decorative-overload",
      "triple-nesting",
      "rainbow-accents",
    ]) {
      expect(DESIGN, `${pattern} is missing`).toContain(`\`${pattern}\``);
    }
  });

  it("declares at least three responsive breakpoints", () => {
    for (const bp of ["base", "sm", "md", "lg", "xl"]) {
      expect(DESIGN).toMatch(new RegExp(`\\*\\*${bp}\\*\\*:`));
    }
  });
});

describe("frontend smell guards (T3/T4/T7)", () => {
  const files = (dir: string, out: string[] = []): string[] => {
    const { readdirSync, statSync } = require("node:fs") as typeof import("node:fs");
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) files(full, out);
      else if (full.endsWith(".tsx") || full.endsWith(".ts") || full.endsWith(".css")) out.push(full);
    }
    return out;
  };

  const sourceFiles = files(join(process.cwd(), "src"));

  it("has no transition-all", () => {
    const hits = sourceFiles.filter((f) =>
      /transition-all|transition:\s*all/.test(readFileSync(f, "utf-8")),
    );
    expect(hits).toEqual([]);
  });

  it("has no off-scale arbitrary spacing", () => {
    const pattern = /\b(m|p|gap(-[xy])?|space-[xy])[trblxy]?-\[[0-9.]+(px|rem)\]/g;
    const hits: string[] = [];
    for (const f of sourceFiles) {
      const source = readFileSync(f, "utf-8");
      for (const match of source.matchAll(pattern)) hits.push(`${f}: ${match[0]}`);
    }
    expect(hits).toEqual([]);
  });

  it("uses theme tokens rather than raw palette colour classes", () => {
    const pattern =
      /\b(?:bg|text|border|ring|from|to|via|divide)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/;
    const hits = sourceFiles
      .filter((f) => f.endsWith(".tsx") || f.endsWith(".ts"))
      .filter((f) => pattern.test(readFileSync(f, "utf-8")))
      .map((f) => f.replace(process.cwd(), ""));
    expect(hits).toEqual([]);
  });

  it("uses icon components rather than emoji in UI source", () => {
    const pattern = /[\u{1F300}-\u{1FAF6}\u{2728}\u{26A1}\u{2B50}\u{2705}\u{274C}]/u;
    const hits = sourceFiles
      .filter((f) => f.endsWith(".tsx") && pattern.test(readFileSync(f, "utf-8")))
      .map((f) => f.replace(process.cwd(), ""));
    expect(hits).toEqual([]);
  });
});
