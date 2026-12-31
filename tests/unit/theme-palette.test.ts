/**
 * Daylight Switchboard palette contract.
 *
 * The theme is a grey-blue canvas + white work surfaces + ink-blue type + one
 * restrained cobalt signal (blue-grey at night), with every role defined in
 * both modes and components taking colour only from theme tokens.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import tailwindConfig from "../../tailwind.config";

const ROOT = process.cwd();
const CSS = readFileSync(join(ROOT, "src", "app", "globals.css"), "utf-8");

const ROLES = [
  "background", "foreground", "card", "card-foreground", "popover", "popover-foreground",
  "primary", "primary-foreground", "secondary", "secondary-foreground", "muted", "muted-foreground",
  "accent", "accent-foreground", "destructive", "destructive-foreground", "success", "success-foreground",
  "warning", "warning-foreground", "info", "info-foreground", "border", "input", "ring",
  "sidebar", "sidebar-foreground", "sidebar-primary", "sidebar-accent", "sidebar-border", "sidebar-ring",
] as const;

function lightBlock(): string {
  const start = CSS.indexOf(":root,");
  const end = CSS.indexOf("}", start);
  return CSS.slice(start, end);
}
function darkBlock(): string {
  const start = CSS.indexOf(".dark {");
  const end = CSS.indexOf("}", start);
  return CSS.slice(start, end);
}
function role(block: string, name: string): string {
  return new RegExp(`--${name}:\\s*([^;]+);`).exec(block)?.[1] ?? "";
}

describe("the Daylight Switchboard palette", () => {
  it("defines every colour role in both themes", () => {
    const light = lightBlock();
    const dark = darkBlock();
    for (const name of ROLES) {
      expect(light, `--${name} light`).toContain(`--${name}:`);
      expect(dark, `--${name} dark`).toContain(`--${name}:`);
    }
  });

  it("uses a grey-blue canvas and ink type in light, blue-grey and cobalt in dark", () => {
    expect(role(lightBlock(), "background")).toBe("#eceff4");
    expect(role(lightBlock(), "foreground")).toBe("#1b2733");
    expect(role(lightBlock(), "primary")).toBe("#2456a6");
    expect(role(lightBlock(), "card")).toBe("#ffffff");
    expect(role(darkBlock(), "background")).toBe("#10151c");
    expect(role(darkBlock(), "foreground")).toBe("#e1e7ef");
    expect(role(darkBlock(), "primary")).toBe("#7ba7e1");
  });

  it("keeps the light surface lighter than the page and the dark card darker", () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const f = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    expect(lum(role(lightBlock(), "card"))).toBeGreaterThan(lum(role(lightBlock(), "background")));
    expect(lum(role(darkBlock(), "card"))).toBeGreaterThan(lum(role(darkBlock(), "background")));
  });

  it("uses a soft radius and self-hosted Instrument Sans + JetBrains Mono", () => {
    expect(CSS).toContain("--radius: 0.5rem;");
    expect(CSS).toContain('font-family: "Instrument Sans"');
    expect(CSS).toContain('font-family: "JetBrains Mono"');
    expect(CSS).toContain("/fonts/instrument-sans-latin.woff2");
    expect(CSS).toContain("/fonts/jetbrains-mono-latin.woff2");
  });

  it("keeps sans CJK fallbacks on the mono stack so Chinese never drops to serif", () => {
    expect(CSS).toContain('"Noto Sans CJK SC", monospace');
  });

  it("supports reduced motion", () => {
    expect(CSS).toContain("prefers-reduced-motion: reduce");
  });
});

describe("a theme colour can be asked for at partial opacity", () => {
  const config = tailwindConfig as unknown as {
    theme: { extend: { colors: Record<string, unknown> } };
  };
  const colors = config.theme.extend.colors;
  const themeColor = (name: string) => {
    const entry = colors[name];
    if (typeof entry === "function") return entry as (args: { opacityValue?: number | string }) => string;
    return (entry as { DEFAULT?: (args: { opacityValue?: number | string }) => string } | undefined)?.DEFAULT;
  };

  it("every theme role is a function", () => {
    for (const name of ["background", "foreground", "card", "popover", "primary", "secondary", "muted", "accent", "destructive", "success", "warning", "info", "border", "input", "ring"]) {
      const fn = themeColor(name);
      expect(typeof fn, `--${name}`).toBe("function");
      expect(fn!({ opacityValue: undefined })).toBe(`var(--${name})`);
      expect(fn!({ opacityValue: "0.25" })).toContain("25%");
    }
  });
});

describe("components take colour from the theme", () => {
  const OFF_PALETTE =
    /\b(?:bg|text|border|ring|from|to|fill|stroke|decoration|divide|outline|shadow)-(?:slate|gray|grey|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/;
  function filesUnder(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) out.push(...filesUnder(full));
      else if (/\.(tsx|ts|css)$/.test(entry)) out.push(full);
    }
    return out;
  }
  const sources = [...filesUnder(join(ROOT, "src", "app")), ...filesUnder(join(ROOT, "src", "components"))];
  it("has sources to check", () => {
    expect(sources.length).toBeGreaterThan(50);
  });
  it("no component hardcodes a palette colour", () => {
    const hits: string[] = [];
    for (const file of sources) {
      const hit = OFF_PALETTE.exec(readFileSync(file, "utf-8"));
      if (hit) hits.push(`${file.slice(ROOT.length + 1)}: ${hit[0]}`);
    }
    expect(hits).toEqual([]);
  });
});
