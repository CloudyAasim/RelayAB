/**
 * tests/unit/assistant-media-proposal-mode.test.ts
 *
 * A media provider has a mode, a template id (preset) and, for passthrough, an
 * optional path list. The assistant can propose all three so an assistant-built
 * row is not stuck on the route's default.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { checkProposal } from "@/lib/assistant/proposal-validation";

const TOOLS = readFileSync(join(process.cwd(), "src", "lib", "assistant", "tools.ts"), "utf-8");

describe("media provider proposals can carry the mode", () => {
  it("accepts a mode and its passthrough paths on update", () => {
    const gate = checkProposal("media_provider.update", {
      mode: "passthrough",
      passthroughPaths: ["/v1/images/generations"],
    });
    expect(gate.ok).toBe(true);
  });

  it("accepts a preset template on create", () => {
    const gate = checkProposal("media_provider.create", {
      name: "assistant-made",
      models: { "img-1": { upstreamId: "img-1" } },
      mode: "preset",
      presetId: "openai-image",
    });
    expect(gate.ok).toBe(true);
    // Retired ids stay accepted and resolve to the merged template.
    const legacy = checkProposal("media_provider.create", {
      name: "assistant-made-legacy",
      models: { "img-1": { upstreamId: "img-1" } },
      mode: "preset",
      presetId: "openai-images-edit",
    });
    expect(legacy.ok).toBe(true);
  });

  it("accepts custom mode on create", () => {
    const gate = checkProposal("media_provider.create", {
      name: "assistant-made",
      models: { "img-1": { upstreamId: "img-1" } },
      mode: "custom",
    });
    expect(gate.ok).toBe(true);
  });

  it("refuses a mode the panel does not know", () => {
    const gate = checkProposal("media_provider.update", { mode: "native" });
    expect(gate.ok).toBe(false);
  });

  it("refuses the retired legacy mode spellings", () => {
    for (const mode of ["spec", "advanced", "simple", "restricted"]) {
      const gate = checkProposal("media_provider.update", { mode });
      expect(gate.ok, mode).toBe(false);
    }
  });

  it("the tool schemas offer the new fields", () => {
    expect(TOOLS).toContain('t("propose_media_provider_update.mode")');
    expect(TOOLS).toContain('t("propose_media_provider_update.presetId")');
    expect(TOOLS).toContain('t("propose_media_provider_update.passthroughPaths")');
    expect(TOOLS).toContain('t("propose_media_provider_create.mode")');
    expect(TOOLS).toContain('enum: ["preset", "custom", "passthrough"]');
    // And the executors copy them into the payload rather than dropping them.
    expect(TOOLS).toContain("patch.mode = args.mode");
    expect(TOOLS).toContain("patch.presetId = normalizeMediaTemplateId(args.presetId)");
    expect(TOOLS).toContain("patch.passthroughPaths = args.passthroughPaths");
    expect(TOOLS).toContain("spec.mode = args.mode");
  });
});
