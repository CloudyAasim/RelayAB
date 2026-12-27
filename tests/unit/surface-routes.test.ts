/**
 * tests/unit/surface-routes.test.ts
 *
 * How a provider answers a client surface — the whole of it.
 *
 * A row stores its mode (`passthrough` / `preset` / `custom`), the dialects
 * its vendor speaks (`upstreamDialects`) and, for custom mode, one route per
 * client surface. This file pins the three modes and the round-trip of the
 * stored table.
 */
import { describe, it, expect } from "vitest";
import {
  dialectsOf,
  normalizeProtocolMode,
  ownDialectOf,
  parseRoutes,
  passthroughRoutes,
  presetRoutes,
  resolveRoutes,
  routesOf,
  serializeRoutes,
  servesSurface,
  targetDialect,
  type Dialect,
  type SurfaceId,
  type SurfaceRoutes,
} from "@/lib/protocol/surface-routes";

function targets(routes: SurfaceRoutes): (Dialect | null)[] {
  return (["openai-chat", "openai-responses", "anthropic-messages", "gemini-generate"] as SurfaceId[]).map(
    (surface) => targetDialect(routes[surface], surface),
  );
}

describe("the three protocol modes", () => {
  it("passthrough answers every declared surface in its own vocabulary", () => {
    const routes = routesOf({
      protocolMode: "passthrough",
      upstreamDialects: ["chat", "responses", "anthropic", "gemini"],
    });
    expect(targets(routes)).toEqual(["chat", "responses", "anthropic", "gemini"]);
    expect(dialectsOf(routes).sort()).toEqual(["anthropic", "chat", "gemini", "responses"]);
    expect(targets(routesOf({ protocolMode: "passthrough", upstreamDialects: [] }))).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  it("preset derives the routes from the upstream's own declaration", () => {
    const routes = routesOf({
      protocolMode: "preset",
      upstreamDialects: ["chat", "responses"],
    });
    expect(targets(routes)).toEqual(["chat", "responses", "chat", "chat"]);
  });

  it("and one dialect is enough for the vendor to be reachable", () => {
    const routes = routesOf({ protocolMode: "preset", upstreamDialects: ["gemini"] });
    expect(targets(routes)).toEqual(["gemini", "gemini", "gemini", "gemini"]);
    expect(dialectsOf(routes)).toEqual(["gemini"]);
  });

  it("preset with no dialect falls back to chat, so every surface still answers", () => {
    expect(targets(routesOf({ protocolMode: "preset", upstreamDialects: [] }))).toEqual([
      "chat",
      "chat",
      "chat",
      "chat",
    ]);
    expect(targets(presetRoutes([]))).toEqual([null, null, null, null]);
  });

  it("custom uses the stored route table and ignores upstreamDialects", () => {
    const routes = routesOf({
      protocolMode: "custom",
      upstreamDialects: ["gemini"],
      surfaceRoutes: serializeRoutes({
        "openai-chat": { kind: "unsupported" },
        "openai-responses": { kind: "passthrough" },
        "anthropic-messages": { kind: "route", dialect: "responses" },
        "gemini-generate": { kind: "unsupported" },
      }),
    });
    expect(targets(routes)).toEqual([null, "responses", "responses", null]);
  });

  it("custom with no usable table falls back to the OpenAI-compatible default", () => {
    const routes = routesOf({
      protocolMode: "custom",
      surfaceRoutes: ["{not json", JSON.stringify({ surface: "nowhere", kind: "route" })],
    });
    expect(targets(routes)).toEqual(["chat", "chat", "chat", "chat"]);
  });

  it("custom skips malformed entries and keeps the usable ones", () => {
    const table = [
      "{not json",
      JSON.stringify({ surface: "openai-chat", kind: "route", dialect: "chat" }),
    ];
    const routes = routesOf({ protocolMode: "custom", surfaceRoutes: table });
    expect(targets(routes)).toEqual(["chat", null, null, null]);
    expect(
      servesSurface(
        { protocolMode: "custom", surfaceRoutes: ["{not json"] },
        "openai-chat",
      ),
    ).toBe(true);
  });

  it("normalizes retired mode spellings onto the default instead of interpreting them", () => {
    expect(normalizeProtocolMode("advanced")).toBe("passthrough");
    expect(normalizeProtocolMode("simple")).toBe("passthrough");
    expect(normalizeProtocolMode(null)).toBe("passthrough");
    expect(
      targets(
        routesOf({
          protocolMode: "simple",
          surfaceRoutes: serializeRoutes({
            "openai-chat": { kind: "passthrough" },
            "openai-responses": { kind: "unsupported" },
            "anthropic-messages": { kind: "unsupported" },
            "gemini-generate": { kind: "unsupported" },
          }),
        }),
      ),
    ).toEqual([null, null, null, null]);
  });
});

describe("the shape of the thing itself", () => {
  it("a surface's own dialect is the one it speaks", () => {
    expect(ownDialectOf("openai-chat")).toBe("chat");
    expect(ownDialectOf("openai-responses")).toBe("responses");
    expect(ownDialectOf("anthropic-messages")).toBe("anthropic");
    expect(ownDialectOf("gemini-generate")).toBe("gemini");
  });

  it("and a table round-trips", () => {
    const routes = passthroughRoutes(["chat", "responses", "anthropic", "gemini"]);
    expect(targets(parseRoutes(serializeRoutes(routes))!)).toEqual(targets(routes));
  });

  it("serialization always writes all four surfaces", () => {
    const stored = serializeRoutes({
      "openai-chat": { kind: "passthrough" },
      "openai-responses": { kind: "unsupported" },
      "anthropic-messages": { kind: "unsupported" },
      "gemini-generate": { kind: "unsupported" },
    });
    expect(stored).toHaveLength(4);
    expect(targets(parseRoutes(stored)!)).toEqual(["chat", null, null, null]);
  });

  it("resolveRoutes follows the writer's mode and ignores old vocabulary", () => {
    expect(
      targets(
        resolveRoutes({ protocolMode: "passthrough", upstreamDialects: ["chat"] })!,
      ),
    ).toEqual(["chat", null, null, null]);
    expect(
      targets(
        resolveRoutes({ protocolMode: "preset", upstreamDialects: ["gemini"] })!,
      ),
    ).toEqual(["gemini", "gemini", "gemini", "gemini"]);
    expect(resolveRoutes({ protocolMode: null })).toBeNull();
  });
});
