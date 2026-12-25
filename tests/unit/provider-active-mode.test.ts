/**
 * tests/unit/provider-active-mode.test.ts
 *
 * The protocol modes decide which configuration is live:
 *
 *   - `preset`      — routing follows the declared upstream dialects; parameter
 *                     rules are not applied.
 *   - `custom`      — the explicit route table decides, and per-interface
 *                     parameter rules (`textSpecs`) apply.
 *   - `passthrough` — every surface is forwarded as it arrived; no rules apply.
 *
 * A pre-upgrade row without a stored mode keeps applying its rules if it has
 * any, which is what it did before the modes were redesigned.
 *
 * `activeSpecFor` is the single gate all proxy paths go through, so no call
 * site can forget the mode.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { activeModeOf, activeSpecFor, textSpecsActive } from "@/lib/protocol/text-specs";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf-8");

const spec = (protocol: string) => JSON.stringify({ specVersion: 1, protocol, parameters: {} });

describe("which configuration is in effect", () => {
  it("only custom mode applies the per-interface rules", () => {
    expect(textSpecsActive({ protocolMode: "custom", textSpecs: [spec("openai-chat")] })).toBe(true);
    expect(textSpecsActive({ protocolMode: "custom", textSpecs: [] })).toBe(true);
    expect(textSpecsActive({ protocolMode: "preset", textSpecs: [spec("openai-chat")] })).toBe(false);
    expect(textSpecsActive({ protocolMode: "passthrough", textSpecs: [spec("openai-chat")] })).toBe(
      false,
    );
  });

  it("and a row written before the field keeps what it always did", () => {
    // Otherwise every existing provider would silently stop applying its rules
    // on upgrade — the rules would still be in the row, and doing nothing.
    expect(textSpecsActive({ textSpecs: [spec("openai-chat")] })).toBe(true);
    expect(textSpecsActive({ textSpecs: [] })).toBe(false);
    expect(textSpecsActive({})).toBe(false);
    // Retired mode spellings are still folded the way the migration folds them.
    expect(textSpecsActive({ protocolMode: "simple", textSpecs: [spec("openai-chat")] })).toBe(
      true,
    );
    expect(textSpecsActive({ protocolMode: "advanced", upstreamDialects: ["chat"] })).toBe(false);
    expect(textSpecsActive({ protocolMode: "advanced", upstreamDialects: [] })).toBe(true);
  });

  it("exposes the legacy simple/advanced vocabulary", () => {
    expect(activeModeOf({ protocolMode: "custom", textSpecs: [] })).toBe("advanced");
    expect(activeModeOf({ protocolMode: "preset", textSpecs: [spec("openai-chat")] })).toBe(
      "simple",
    );
  });
});

describe("the engine honours it, not the screen", () => {
  it("preset mode: the rules are kept and not applied", () => {
    const provider = {
      protocolMode: "preset",
      upstreamDialects: ["chat"],
      textSpecs: [spec("openai-chat")],
    };
    expect(activeSpecFor(provider, "openai-chat")).toBeNull();
    // Kept, not dropped: switching back to custom is a switch, not an edit.
    expect(provider.textSpecs).toHaveLength(1);
  });

  it("custom mode: the rules apply", () => {
    const provider = { protocolMode: "custom", textSpecs: [spec("openai-chat")] };
    expect(activeSpecFor(provider, "openai-chat")?.protocol).toBe("openai-chat");
  });

  it("passthrough mode: the rules do not apply", () => {
    const provider = { protocolMode: "passthrough", textSpecs: [spec("openai-chat")] };
    expect(activeSpecFor(provider, "openai-chat")).toBeNull();
  });

  it("a surface with no rule is still none, either way", () => {
    const provider = { protocolMode: "custom", textSpecs: [spec("openai-chat")] };
    expect(activeSpecFor(provider, "anthropic-messages")).toBeNull();
  });

  it("and all proxy paths go through the gate", () => {
    // A call site using `specForSurface` directly would be a request answering
    // from a configuration the operator had switched off.
    for (const file of [
      "src/lib/proxy/dialects/chat.ts",
      "src/lib/proxy/dialects/responses.ts",
      "src/lib/proxy/dialects/gemini.ts",
      "src/lib/proxy/anthropic.ts",
    ]) {
      const src = read(...file.split("/"));
      expect(src, `${file} bypasses the gate`).not.toMatch(
        /specForSurface\(readTextSpecs\(provider\)/,
      );
      expect(src, `${file} does not use the gate`).toMatch(/activeSpecFor\(provider,/);
    }
  });
});

describe("the mode is stored and migrated, not inferred on every read", () => {
  it("the mode, dialects and routes columns exist on an existing database", () => {
    const sql = read("src", "lib", "db", "sqlite.ts");
    expect(sql).toMatch(/\{ table: "providers", column: "protocol_mode", type: "TEXT" \}/);
    expect(sql).toMatch(/\{ table: "providers", column: "upstream_dialects", type: "TEXT" \}/);
  });

  it("the v11 migration folds the retired modes onto the new three", () => {
    const sql = read("src", "lib", "db", "sqlite.ts");
    expect(sql).toMatch(/version: 11/);
    expect(sql).toMatch(/UPDATE providers SET protocol_mode = 'custom'\s*\n\s*WHERE protocol_mode = 'simple'/);
    expect(sql).toMatch(/UPDATE providers SET protocol_mode = 'preset'\s*\n\s*WHERE protocol_mode = 'advanced'/);
    expect(sql).toMatch(/UPDATE providers SET protocol_mode = 'custom'\s*\n\s*WHERE protocol_mode = 'advanced'/);
  });

  it("both write paths carry the mode and its routing", () => {
    const repo = read("src", "lib", "db", "providers.ts");
    expect(repo, "create does not write the mode").toMatch(/protocolMode,\s*\n\s*upstreamDialects,/);
    expect(repo, "update does not write the mode").toMatch(
      /JSON\.stringify\(merged\.surfaceRoutes \?\? \[\]\),\s*\n\s*merged\.protocolMode,\s*\n\s*JSON\.stringify\(merged\.upstreamDialects \?\? \[\]\),\s*\n\s*merged\.realtimeUrl \?\? null,\s*\n\s*merged\.updatedAt,/,
    );
    expect(repo, "the UPDATE has no column for it").toMatch(
      /surface_routes = \?, protocol_mode = \?,\s*\n\s*upstream_dialects = \?, realtime_url = \?, updated_at = \?/,
    );
  });

  it("the admin API accepts the new fields, on both verbs", () => {
    // The PATCH schema is `.strict()`, so a field the editor starts sending
    // without a declaration here is refused outright.
    for (const file of [
      "src/app/api/admin/providers/route.ts",
      "src/app/api/admin/providers/[id]/route.ts",
    ]) {
      const src = read(...file.split("/"));
      expect(src, `${file} does not declare the mode`).toMatch(
        /protocolMode: z\.enum\(\["preset", "custom", "passthrough"\]\)\.optional\(\),/,
      );
      expect(src, `${file} does not declare the dialects`).toMatch(/upstreamDialects: z\s*\n/);
      expect(src, `${file} does not declare the routes`).toMatch(/surfaceRoutes: z\s*\n/);
    }
  });
});

describe("the list reports the stored mode", () => {
  it("the cell is told the mode from the entity", () => {
    const page = read("src", "app", "(admin)", "admin", "providers", "page.tsx");
    expect(page).toMatch(/mode=\{p\.protocolMode\}/);
    expect(page).toMatch(/const advanced = mode === "custom";/);
  });
});
