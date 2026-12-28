/**
 * tests/unit/media-form-mode-fields.test.ts
 *
 * The media provider form shows the fields the chosen mode can actually use.
 *
 * Three modes:
 *   - `preset` — pick a built-in vendor template; the specs come from it;
 *   - `custom` — the declarative specs JSON editor;
 *   - `passthrough` — the optional path allowlist; no specs.
 *
 * Models are no longer a JSON textarea in any mode: they are the structured
 * table, rendered by `MediaModelsEditor` regardless of mode.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE = readFileSync(
  join(process.cwd(), "src", "app", "(admin)", "admin", "media-providers", "MediaProviderForm.tsx"),
  "utf8",
);

describe("media provider form fields follow the mode", () => {
  it("renders the spec editor only in custom mode", () => {
    expect(SOURCE).toContain('{mode === "custom" && (');
    const block = SOURCE.slice(SOURCE.indexOf('{mode === "custom" && ('));
    expect(block).toContain("admin.mediaProviders.specs");
  });

  it("puts the template picker, model import, JSON editor and title in one framed box", () => {
    const block = SOURCE.slice(
      SOURCE.indexOf('{mode === "custom" && ('),
      SOURCE.indexOf('{mode === "passthrough" && ('),
    );
    expect(block).toContain('className="space-y-3 rounded-md border border-border bg-muted/20 p-3"');
    expect(block).toContain("admin.mediaProviders.specs");
    expect(block).toContain("admin.mediaProviders.specsTemplate");
    expect(block).toContain("admin.mediaProviders.modelsImport");
    expect(block).toContain("<Select");
    expect(block).toContain("<Textarea");
    expect(block).toContain("templates.map((tpl) => (");
    // The old loose row of template links is gone.
    expect(block).not.toContain("text-primary hover:underline");
  });

  it("renders the template picker only in preset mode", () => {
    expect(SOURCE).toContain('{mode === "preset" && (');
    const block = SOURCE.slice(SOURCE.indexOf('{mode === "preset" && ('));
    expect(block).toContain("admin.mediaProviders.preset");
  });

  it("does not send specs from a preset or passthrough form", () => {
    expect(SOURCE).toContain("...(mode === \"custom\" ? { specs } : {})");
    expect(SOURCE).toContain("...(mode === \"preset\" ? { presetId } : {})");
  });

  it("offers all three modes from the stored value", () => {
    expect(SOURCE).toContain("<Select");
    expect(SOURCE).toContain("MEDIA_PROVIDER_UI_MODES.map");
    expect(SOURCE).toContain('provider?.mode ?? "custom"');
    expect(SOURCE).not.toContain('editing ? "custom" : "preset"');
    expect(SOURCE).not.toContain("normalizeMediaProviderMode");
  });

  it("shows the allowlist only for passthrough", () => {
    expect(SOURCE).toContain('{mode === "passthrough" && (');
  });

  it("always renders the structured model editor", () => {
    expect(SOURCE).toContain("<MediaModelsEditor");
    expect(SOURCE).toContain("models: modelsFromRows(modelRows)");
    expect(SOURCE).not.toContain("JSON.stringify(models");
  });

  it("validates model rows before saving", () => {
    expect(SOURCE).toContain("modelRowsProblem(modelRows)");
    expect(SOURCE).toContain("admin.mediaProviders.modelsDuplicate");
    expect(SOURCE).toContain("admin.mediaProviders.modelsEmptyId");
  });

  it("keeps the advanced path reachable from a preset", () => {
    expect(SOURCE).toContain("switchToCustomFromTemplate");
    expect(SOURCE).toContain("admin.mediaProviders.presetEditAdvanced");
  });
});
