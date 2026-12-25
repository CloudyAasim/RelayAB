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

  it("renders the template picker only in preset mode", () => {
    expect(SOURCE).toContain('{mode === "preset" && (');
    const block = SOURCE.slice(SOURCE.indexOf('{mode === "preset" && ('));
    expect(block).toContain("admin.mediaProviders.preset");
  });

  it("does not send specs from a preset or passthrough form", () => {
    expect(SOURCE).toContain("...(mode === \"custom\" ? { specs } : {})");
    expect(SOURCE).toContain("...(mode === \"preset\" ? { presetId } : {})");
  });

  it("offers all three modes and folds a legacy row onto them", () => {
    expect(SOURCE).toContain("<Select");
    expect(SOURCE).toContain("MEDIA_PROVIDER_UI_MODES.map");
    expect(SOURCE).toContain("normalizeMediaProviderMode(");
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
