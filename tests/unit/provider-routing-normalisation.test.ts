/**
 * tests/unit/provider-routing-normalisation.test.ts
 *
 * One answer to "how does each surface reach this provider".
 *
 * ## The hole this closes
 *
 * The route table became the answer about routing, and the columns that came
 * before it were still being written by hand. That is **two answers to one
 * question**, and they were not connected:
 *
 *  - a table that said "nothing is served" was stored as an empty array, and
 *    an empty array read as "this row predates the table" — so a provider whose
 *    every surface had been switched off came back switched **on**;
 *  - a writer that only knew the old vocabulary (the assistant does) changed
 *    those columns, and the table outvoted them: the change was saved, the
 *    diff said it was applied, and nothing happened;
 *  - the same for the mode: changing which dialects a vendor speaks in
 *    advanced mode did not change how any surface reached it.
 *
 * So the routing is now resolved in **one place**, and the table is what gets
 * written. The columns are derived from it.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { __resetDbForTest, getOne, run } from "@/lib/db/sqlite";
import { createProvider, getProviderById, updateProvider } from "@/lib/db/providers";
import {
  emptyRoutes,
  routesOf,
  serializeRoutes,
  type SurfaceRoutes,
} from "@/lib/protocol/surface-routes";

/** A table in which every surface is switched off. */
const ALL_OFF: SurfaceRoutes = {
  "openai-chat": { kind: "unsupported" },
  "openai-responses": { kind: "unsupported" },
  "anthropic-messages": { kind: "unsupported" },
  "gemini-generate": { kind: "unsupported" },
};

describe("the stored table", () => {
  it("writes all four surfaces, including the ones that are not served", () => {
    // The bug: "not served" was the absence of an entry, and the absence of an
    // entry was the absence of a table.
    const stored = serializeRoutes(ALL_OFF);
    expect(stored).toHaveLength(4);
    expect(stored.every((raw) => raw.includes('"unsupported"'))).toBe(true);
  });

  it("round-trips a table that says nothing is served", () => {
    const back = routesOf({
      protocolMode: "custom",
      surfaceRoutes: serializeRoutes(ALL_OFF),
    });
    for (const surface of Object.keys(ALL_OFF) as Array<keyof SurfaceRoutes>) {
      expect(back[surface]).toEqual({ kind: "unsupported" });
    }
  });

  it("and a row that says nothing is served stays that way", async () => {
    // The regression, end to end: the row is written, read back from the
    // database, and still off.
    const created = await createProvider({
      name: "Off",
      kind: "openai",
      apiKey: "sk-x",
      modelMapping: { m: "m" },
    });
    await updateProvider(created.id, { surfaceRoutes: serializeRoutes(ALL_OFF) });

    const stored = await getProviderById(created.id);
    expect(stored).toBeTruthy();
    const routes = routesOf(stored!);
    expect(routes["openai-chat"].kind).toBe("unsupported");
    expect(routes["openai-responses"].kind).toBe("unsupported");
    expect(routes["anthropic-messages"].kind).toBe("unsupported");
    expect(routes["gemini-generate"].kind).toBe("unsupported");
  });
});

describe("the write boundary", () => {
  beforeEach(() => {
    __resetDbForTest();
  });

  it("keeps the table and drops the retired columns", async () => {
    const created = await createProvider({
      name: "V",
      kind: "openai",
      apiKey: "sk-x",
      modelMapping: { m: "m" },
    });
    const updated = await updateProvider(created.id, {
      surfaceRoutes: serializeRoutes({
        "openai-chat": { kind: "passthrough" },
        "openai-responses": { kind: "passthrough" },
        "anthropic-messages": { kind: "unsupported" },
        "gemini-generate": { kind: "unsupported" },
      }),
    });
    // Sending only a route table implies custom mode.
    expect(updated!.protocolMode).toBe("custom");
    expect(routesOf(updated!)["openai-responses"]).toEqual({ kind: "passthrough" });
    const columns = getOne<{ n: number }>(
      "SELECT COUNT(*) AS n FROM pragma_table_info('providers') WHERE name IN ('upstream_format','openai_enabled','anthropic_enabled','anthropic_mode','text_spec','active_mode')",
    );
    expect(columns!.n).toBe(0);
  });

  it("lets an explicit route table replace the previous one", async () => {
    // The route table is the single answer; writing a new one replaces it
    // wholesale instead of being outvoted by a stale table.
    const created = await createProvider({
      name: "V",
      kind: "openai",
      apiKey: "sk-x",
      modelMapping: { m: "m" },
      protocolMode: "custom",
    });
    const updated = await updateProvider(created.id, {
      surfaceRoutes: serializeRoutes({
        "openai-chat": { kind: "unsupported" },
        "openai-responses": { kind: "unsupported" },
        "anthropic-messages": { kind: "passthrough" },
        "gemini-generate": { kind: "unsupported" },
      }),
    });
    expect(routesOf(updated!)["anthropic-messages"]).toEqual({ kind: "passthrough" });
    expect(routesOf(updated!)["openai-chat"]).toEqual({ kind: "unsupported" });
  });

  it("keeps the table when the patch says nothing about the routing", async () => {
    const created = await createProvider({
      name: "V",
      kind: "openai",
      apiKey: "sk-x",
      modelMapping: { m: "m" },
    });
    const withTable = await updateProvider(created.id, {
      surfaceRoutes: serializeRoutes({
        "openai-chat": { kind: "passthrough" },
        "openai-responses": { kind: "route", dialect: "chat" },
        "anthropic-messages": { kind: "unsupported" },
        "gemini-generate": { kind: "unsupported" },
      }),
    });
    const renamed = await updateProvider(created.id, { name: "Renamed" });
    expect(renamed!.name).toBe("Renamed");
    expect(routesOf(renamed!)).toEqual(routesOf(withTable!));
  });

  it("lets the mode decide, and the dialects with it", async () => {
    // Advanced mode: which dialects the vendor speaks decides how each surface
    // reaches it. Before this, changing the dialects changed nothing at all.
    const created = await createProvider({
      name: "V",
      kind: "openai",
      apiKey: "sk-x",
      modelMapping: { m: "m" },
    });
    const updated = await updateProvider(created.id, {
      protocolMode: "preset",
      upstreamDialects: ["gemini"],
    });
    // The vendor speaks Gemini, so the Gemini surface is its own — reached the
    // way the client asked — and the other surfaces are translated into it.
    expect(routesOf(updated!)["gemini-generate"]).toEqual({ kind: "passthrough" });
    expect(routesOf(updated!)["openai-chat"]).toEqual({ kind: "route", dialect: "gemini" });
    expect(routesOf(updated!)["openai-responses"]).toEqual({ kind: "route", dialect: "gemini" });
  });

  it("and passthrough mode serves only the declared upstream dialects", async () => {
    const created = await createProvider({
      name: "V",
      kind: "openai",
      apiKey: "sk-x",
      modelMapping: { m: "m" },
    });
    // The default dialect for an OpenAI-kind row is chat.
    const updated = await updateProvider(created.id, { protocolMode: "passthrough" });
    expect(routesOf(updated!)["openai-chat"]).toEqual({ kind: "passthrough" });
    expect(routesOf(updated!)["openai-responses"]).toEqual({ kind: "unsupported" });
    expect(routesOf(updated!)["anthropic-messages"]).toEqual({ kind: "unsupported" });
    expect(routesOf(updated!)["gemini-generate"]).toEqual({ kind: "unsupported" });

    const both = await updateProvider(created.id, {
      protocolMode: "passthrough",
      upstreamDialects: ["chat", "responses"],
    });
    expect(routesOf(both!)["openai-chat"]).toEqual({ kind: "passthrough" });
    expect(routesOf(both!)["openai-responses"]).toEqual({ kind: "passthrough" });
    expect(routesOf(both!)["anthropic-messages"]).toEqual({ kind: "unsupported" });
  });
});

describe("the v13 cleanup migration", () => {
  const originalPath = process.env.RELAY_DB_PATH;
  let dir = "";

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "relay-routing-migration-"));
    process.env.RELAY_DB_PATH = join(dir, "relay.db");
  });

  afterEach(() => {
    if (originalPath === undefined) delete process.env.RELAY_DB_PATH;
    else process.env.RELAY_DB_PATH = originalPath;
    __resetDbForTest();
    if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });

  /** Open the database (creating it on the first call) and let the migrations run. */
  async function open(): Promise<void> {
    __resetDbForTest();
    getOne<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master");
  }

  /** Put the database back at schema version 12 so reopening runs v13. */
  function rewindTo12(): void {
    run("DELETE FROM schema_version WHERE version >= 13");
  }

  it("drops the retired provider columns and Realtime leftovers", async () => {
    await open();
    for (const column of [
      "upstream_format",
      "openai_enabled",
      "anthropic_enabled",
      "anthropic_mode",
      "text_spec",
      "active_mode",
      "realtime_url",
    ]) {
      run(`ALTER TABLE providers ADD COLUMN ${column} TEXT`);
    }
    run("ALTER TABLE users ADD COLUMN realtime_model TEXT");
    run("ALTER TABLE assistant_settings ADD COLUMN realtime_config TEXT");
    run("CREATE TABLE assistant_realtime_threads (id TEXT PRIMARY KEY)");
    rewindTo12();

    await open();

    const providerColumns = getOne<{ n: number }>(
      "SELECT COUNT(*) AS n FROM pragma_table_info('providers') WHERE name IN ('upstream_format','openai_enabled','anthropic_enabled','anthropic_mode','text_spec','active_mode','realtime_url')",
    )!;
    expect(providerColumns.n).toBe(0);
    expect(
      getOne<{ n: number }>(
        "SELECT COUNT(*) AS n FROM pragma_table_info('users') WHERE name = 'realtime_model'",
      )!.n,
    ).toBe(0);
    expect(
      getOne<{ n: number }>(
        "SELECT COUNT(*) AS n FROM pragma_table_info('assistant_settings') WHERE name = 'realtime_config'",
      )!.n,
    ).toBe(0);
    expect(
      getOne<{ n: number }>(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'assistant_realtime_threads'",
      )!.n,
    ).toBe(0);
  });

  it("coerces retired modes and unknown preset ids instead of keeping compatibility shims", async () => {
    await open();
    run(
      `INSERT INTO providers
         (id, name, kind, base_url, encrypted_api_key, model_mapping, model_configs,
          enabled, priority, headers, text_specs, surface_routes, protocol_mode,
          upstream_dialects, created_at, updated_at)
       VALUES ('r1','Old','openai',NULL,'enc','{}','{}',1,1,'{}','[]','[]','simple','[]','2026-01-01','2026-01-01')`,
    );
    run(
      `INSERT INTO media_providers
         (id, name, base_url, encrypted_api_key, enabled, priority, mode,
          preset_id, passthrough_paths, models, specs, created_at, updated_at)
       VALUES
         ('m1','Old spec','https://a','enc',1,1,'advanced','','[]','{}','[]','2026-01-01','2026-01-01'),
         ('m2','Old preset','https://b','enc',1,1,'preset','minimax-image','[]','{}','[]','2026-01-01','2026-01-01'),
         ('m3','Current preset','https://c','enc',1,1,'preset','minimax','[]','{}','[]','2026-01-01','2026-01-01')`,
    );
    rewindTo12();

    await open();

    expect(
      getOne<{ protocol_mode: string }>("SELECT protocol_mode FROM providers WHERE id = 'r1'")!
        .protocol_mode,
    ).toBe("passthrough");
    expect(
      getOne<{ mode: string }>("SELECT mode FROM media_providers WHERE id = 'm1'")!.mode,
    ).toBe("custom");
    const oldPreset = getOne<{ mode: string; preset_id: string }>(
      "SELECT mode, preset_id FROM media_providers WHERE id = 'm2'",
    )!;
    expect(oldPreset.mode).toBe("custom");
    expect(oldPreset.preset_id).toBe("");
    expect(
      getOne<{ mode: string; preset_id: string }>(
        "SELECT mode, preset_id FROM media_providers WHERE id = 'm3'",
      ),
    ).toEqual({ mode: "preset", preset_id: "minimax" });
  });
});
