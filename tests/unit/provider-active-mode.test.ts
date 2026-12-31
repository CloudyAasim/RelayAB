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
 * Retired mode spellings have no meaning here: only an explicit `custom`
 * mode applies the rules.
 *
 * `activeSpecFor` is the single gate all proxy paths go through, so no call
 * site can forget the mode.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { activeSpecFor, textSpecsActive } from "@/lib/protocol/text-specs";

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

  it("a missing or retired mode never activates the rules", () => {
    expect(textSpecsActive({ textSpecs: [spec("openai-chat")] })).toBe(false);
    expect(textSpecsActive({ protocolMode: "simple", textSpecs: [spec("openai-chat")] })).toBe(
      false,
    );
    expect(textSpecsActive({ protocolMode: "advanced", textSpecs: [spec("openai-chat")] })).toBe(
      false,
    );
    expect(textSpecsActive({})).toBe(false);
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
  it("the mode, dialects and routes columns live in the base schema", () => {
    const sql = read("src", "lib", "db", "sqlite.ts");
    for (const column of ["protocol_mode", "upstream_dialects", "surface_routes"]) {
      expect(sql).toContain(column);
    }
    expect(sql).not.toMatch(/DATA_MIGRATIONS|ADDED_COLUMNS|schema_version/);
  });

  it("both write paths carry the mode and its routing", () => {
    const repo = read("src", "lib", "db", "providers.ts");
    expect(repo, "create does not write the mode").toMatch(/protocolMode,\s*\n\s*upstreamDialects,/);
    expect(repo, "update does not write the mode").toMatch(
      /JSON\.stringify\(merged\.surfaceRoutes \?\? \[\]\),\s*\n\s*merged\.protocolMode,\s*\n\s*JSON\.stringify\(merged\.upstreamDialects \?\? \[\]\),\s*\n\s*merged\.updatedAt,/,
    );
    expect(repo, "the UPDATE has no column for it").toMatch(
      /text_specs = \?, surface_routes = \?,\s*\n\s*protocol_mode = \?, upstream_dialects = \?, updated_at = \?/,
    );
  });

  it("the admin API accepts the new fields, on both verbs", () => {
    // The PATCH schema is `.strict()`, so a field the editor starts sending
    // without a declaration here is refused outright. Both schemas live in
    // the shared admin contracts and are re-exported by the route for tests.
    const contracts = read("src", "lib", "api", "contracts", "admin.ts");
    expect(contracts.match(/protocolMode: z\.enum\(\["preset", "custom", "passthrough"\]\)\.optional\(\),/g)).toHaveLength(2);
    expect(contracts.match(/upstreamDialects: z\s*\n/g)).toHaveLength(2);
    expect(contracts.match(/surfaceRoutes: z\s*\n/g)).toHaveLength(2);
    expect(read("src", "app", "api", "admin", "providers", "route.ts")).toContain("ProviderCreateSchema");
    expect(read("src", "app", "api", "admin", "providers", "[id]", "route.ts")).toContain("ProviderUpdateSchema");
  });
});

describe("the list reports the stored mode", () => {
  it("the cell is told the mode from the entity", () => {
    const page = read("src", "app", "(admin)", "admin", "providers", "page.tsx");
    expect(page).toMatch(/mode=\{p\.protocolMode\}/);
    expect(page).toMatch(/const advanced = mode === "custom";/);
  });
});
