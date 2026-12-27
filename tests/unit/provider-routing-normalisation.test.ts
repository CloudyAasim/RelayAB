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
