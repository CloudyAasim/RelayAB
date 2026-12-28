/**
 * Numeric configuration inputs accept the shorthand operators copy from vendor
 * documentation (`1M`, `128k`, `256K`) instead of requiring bare integers.
 *
 * Parsing is pure and pinned here; the source checks make sure every model /
 * assistant / price field actually uses the shorthand-aware input rather than
 * regressing to `<input type="number">`, which the browser refuses to accept
 * letters in.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement as h } from "react";
import {
  parseIntegerShorthand,
  parseNumberShorthand,
} from "@/lib/format/number";
import { NumericInput } from "@/components/ui/NumericInput";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf-8");

describe("parseNumberShorthand", () => {
  it("reads common suffixes regardless of case and spacing", () => {
    expect(parseNumberShorthand("1M")).toBe(1_000_000);
    expect(parseNumberShorthand("1m")).toBe(1_000_000);
    expect(parseNumberShorthand("128k")).toBe(128_000);
    expect(parseNumberShorthand("128 K")).toBe(128_000);
    expect(parseNumberShorthand("256K")).toBe(256_000);
    expect(parseNumberShorthand("1.5M")).toBe(1_500_000);
    expect(parseNumberShorthand("2B")).toBe(2_000_000_000);
    expect(parseNumberShorthand("1T")).toBe(1_000_000_000_000);
    expect(parseNumberShorthand("5万")).toBe(50_000);
    expect(parseNumberShorthand("2亿")).toBe(200_000_000);
  });

  it("keeps plain numbers, decimals and grouped digits", () => {
    expect(parseNumberShorthand("1048576")).toBe(1_048_576);
    expect(parseNumberShorthand("1,048,576")).toBe(1_048_576);
    expect(parseNumberShorthand("1_048_576")).toBe(1_048_576);
    expect(parseNumberShorthand("0.5")).toBe(0.5);
    expect(parseNumberShorthand(".25")).toBe(0.25);
    expect(parseNumberShorthand("1.")).toBe(1);
    expect(parseNumberShorthand("0")).toBe(0);
    expect(parseNumberShorthand("1 000")).toBe(1_000);
  });

  it("does not carry binary floating point noise into the stored value", () => {
    expect(parseNumberShorthand("1.1k")).toBe(1100);
    expect(parseNumberShorthand("2.5k")).toBe(2500);
  });

  it("refuses blank, malformed and overflowing input", () => {
    for (const bad of ["", "   ", "M", "1MM", "1e6", "1.2.3", "--1", "abc", "1 mm"]) {
      expect(parseNumberShorthand(bad), `accepted ${JSON.stringify(bad)}`).toBeNull();
    }
  });

  it("integer parsing accepts exact whole results only", () => {
    expect(parseIntegerShorthand("1M")).toBe(1_000_000);
    expect(parseIntegerShorthand("128k")).toBe(128_000);
    expect(parseIntegerShorthand("1.5k")).toBe(1500);
    expect(parseIntegerShorthand("1.5")).toBeNull();
    expect(parseIntegerShorthand("")).toBeNull();
  });
});

describe("NumericInput", () => {
  it("renders a text field, not a number field, so letters can be typed", () => {
    const html = renderToStaticMarkup(
      h(NumericInput, { label: "Context", value: 1048576, onChange: () => {} }),
    );
    expect(html).toContain('type="text"');
    // No numeric inputMode: on phones that opens a digits-only keyboard, which
    // silently makes 1M / 128k impossible to type.
    expect(html).not.toMatch(/inputmode="decimal"/i);
    expect(html).not.toContain('type="number"');
    expect(html).toContain("1048576");
  });

  it("can start blank for optional prices", () => {
    const html = renderToStaticMarkup(
      h(NumericInput, {
        label: "Cache read",
        allowBlank: true,
        value: undefined,
        onChange: () => {},
      }),
    );
    expect(html).toMatch(/value=""/);
  });
});

describe("configuration forms use the shorthand-aware input", () => {
  it("provider model editor", () => {
    const editor = read(
      "src",
      "app",
      "(admin)",
      "admin",
      "providers",
      "ProviderModelsEditor.tsx",
    );
    expect(editor).toContain("useNumericDraft");
    expect(editor).not.toContain('type="number"');
    expect(editor).not.toContain('inputMode="decimal"');
  });

  it("model-notes model configuration", () => {
    const form = read(
      "src",
      "app",
      "(admin)",
      "admin",
      "model-notes",
      "ModelConfigForm.tsx",
    );
    expect(form).toContain("NumericInput");
    expect(form).not.toContain('type="number"');
    for (const field of [
      "contextLength",
      "maxOutputTokens",
      "inputCost",
      "outputCost",
      "cachedInputCost",
      "cacheWriteCost",
    ]) {
      expect(form, `${field} is missing from the form`).toContain(field);
    }
  });

  it("assistant settings context window and output cap", () => {
    const panel = read(
      "src",
      "app",
      "(user)",
      "dashboard",
      "assistant",
      "AssistantSettingsPanel.tsx",
    );
    expect(panel).toContain("useNumericDraft");
    expect(panel).toMatch(/id="assistant-context-length"[\s\S]{0,220}?integer/);
    expect(panel).toMatch(/id="assistant-max-output"[\s\S]{0,220}?integer/);
  });

  it("search price fields", () => {
    for (const rel of [
      ["src", "app", "(admin)", "admin", "search", "SearchProviderForm.tsx"],
      ["src", "app", "(admin)", "admin", "search", "EnvFallbackPrice.tsx"],
    ]) {
      const source = read(...rel);
      expect(source).toContain("NumericInput");
      expect(source).toMatch(/NumericInput[\s\S]{0,160}creditsPerCall|NumericInput[\s\S]{0,160}label=\{t\(\"admin\.search\.price\"\)\}/);
    }
  });

  it("plan weights and all priority fields accept shorthand", () => {
    for (const rel of [
      ["src", "app", "(admin)", "admin", "plans", "PlanForm.tsx"],
      ["src", "app", "(admin)", "admin", "providers", "form", "ProviderForm.tsx"],
      ["src", "app", "(admin)", "admin", "media-providers", "MediaProviderForm.tsx"],
      ["src", "app", "(admin)", "admin", "search", "SearchProviderForm.tsx"],
    ]) {
      const source = read(...rel);
      expect(source).toContain("NumericInput");
      expect(source).toContain("parseNumberShorthand");
      expect(source).not.toContain('type="number"');
    }
    const otherForm = read(
      "src",
      "app",
      "(admin)",
      "admin",
      "other-providers",
      "OtherProviderForm.tsx",
    );
    expect(otherForm).toMatch(/id=\{`pool-weight-\$\{row\.key\}`\}[\s\S]{0,220}?NumericInput|NumericInput[\s\S]{0,220}?pool-weight/);
  });

  it("account quota fields", () => {
    const config = read(
      "src",
      "app",
      "(admin)",
      "admin",
      "users",
      "UserConfig.tsx",
    );
    expect(config).toContain("NumericInput");
    expect(config).toContain("parseNumberShorthand");
    expect(config).not.toMatch(/type="number"[\s\S]{0,120}(quotaLimit|maxActiveKeys)/);
  });
});
