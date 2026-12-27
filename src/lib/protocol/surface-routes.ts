/**
 * src/lib/protocol/surface-routes.ts
 *
 * How one provider answers one client surface — the whole of it, in one place.
 *
 * ## Why this exists
 *
 * A provider row used to answer "which protocol am I" in five columns:
 * `kind`, `upstreamFormat`, `openaiEnabled`, `anthropicEnabled` and
 * `anthropicMode`. Two of them were the same question in two generations of
 * encoding, and the answer was per **face** (two of them) while the clients
 * have four **surfaces**. So a vendor that publishes both `/v1/chat/completions`
 * and `/v1/responses` could not be asked to serve one natively and the other by
 * translation — the row had one dialect for both.
 *
 * This module is the one place that answers it now: **one row per client
 * surface**, each saying one of three things.
 *
 *   - `unsupported` — this provider does not answer this surface.
 *   - `passthrough` — the request goes out in the shape it arrived in.
 *   - `route` — the request goes out in another dialect's shape, rewritten by
 *     the hub (Responses).
 *
 * ## The hub
 *
 * The "通用协议" the operator routes through is Responses: `proxyResponsesViaDialect`
 * is the single place that knows how to reach a given row, and Responses is the
 * shape it knows every row in. So a route to `chat` means "rewrite it into Chat
 * Completions on the way out, and back on the way in".
 *
 * ## Storage
 *
 * A row stores its mode (`protocol_mode`), the dialects its vendor speaks
 * (`upstream_dialects`) and, in custom mode, its per-surface route table
 * (`surface_routes`). No other provider columns describe routing.
 */

/** The dialects a vendor's own API can speak. */
export type Dialect = "chat" | "responses" | "anthropic" | "gemini";

import { SURFACES } from "./text-specs";

/** The client surfaces the gateway serves — the one list, shared. */
export type SurfaceId = (typeof SURFACES)[number]["id"];

/**
 * What one surface does with one provider.
 *
 * `passthrough` is kept apart from `route` even though the two differ only in
 * which dialect is named, because the operator's choice is not "which dialect"
 * but "do I translate this one or not" — and a surface routed to its own
 * dialect by way of the hub would be a conversion that does nothing.
 */
export type SurfaceRoute =
  | { kind: "unsupported" }
  | { kind: "passthrough" }
  | { kind: "route"; dialect: Dialect };

/**
 * The three ways a provider's protocol is configured.
 *
 *   - `preset`      — declare the upstream dialects the vendor speaks; every
 *                     client surface is routed automatically (native where the
 *                     vendor speaks that dialect, translated to the first
 *                     declared dialect otherwise).
 *   - `custom`      — write the per-surface route table yourself, and optionally
 *                     per-interface parameter rules (`textSpecs`).
 *   - `passthrough` — every client surface is forwarded in its own vocabulary.
 */
export type ProtocolMode = "preset" | "custom" | "passthrough";

export const PROTOCOL_MODES: readonly ProtocolMode[] = ["preset", "custom", "passthrough"];

/**
 * The primary mode: forward each client surface in its own protocol, to an
 * upstream that declares it speaks that protocol. No translation and no
 * parameter rewriting, so vendor-specific parameters survive untouched.
 */
export const DEFAULT_PROTOCOL_MODE: ProtocolMode = "passthrough";

/**
 * Protocol translation (preset / custom) is the optional beta path; callers
 * use this to label it consistently in the admin UI, docs and the assistant.
 */
export function isBetaProtocolMode(mode: ProtocolMode): boolean {
  return mode !== "passthrough";
}

/** Coerce an unknown stored value onto the current mode vocabulary. */
export function normalizeProtocolMode(mode: unknown): ProtocolMode {
  return mode === "preset" || mode === "custom" || mode === "passthrough"
    ? mode
    : DEFAULT_PROTOCOL_MODE;
}

/**
 * The dialect a surface speaks when it is not translated.
 *
 * The client's own vocabulary: a Chat Completions client sends a Chat body, a
 * Gemini client sends `contents`. Passing that body on untouched is only
 * correct when the upstream speaks the same dialect.
 */
export function ownDialectOf(surface: SurfaceId): Dialect {
  switch (surface) {
    case "openai-chat":
      return "chat";
    case "openai-responses":
      return "responses";
    case "anthropic-messages":
      return "anthropic";
    case "gemini-generate":
      return "gemini";
  }
}

/** The four surfaces, in the order the editor shows them. */
export const ROUTE_SURFACES: readonly SurfaceId[] = SURFACES.map((s) => s.id);

/** The stored shape: a route per surface. */
export type SurfaceRoutes = Record<SurfaceId, SurfaceRoute>;

/** An empty table — every surface unanswered. */
export function emptyRoutes(): SurfaceRoutes {
  const out = {} as SurfaceRoutes;
  for (const surface of ROUTE_SURFACES) out[surface] = { kind: "unsupported" };
  return out;
}

/**
 * The dialect a route ends up speaking, or null when the surface is not served.
 *
 * `passthrough` names the surface's own dialect; `route` names the target.
 */
export function targetDialect(route: SurfaceRoute, surface: SurfaceId): Dialect | null {
  if (route.kind === "unsupported") return null;
  if (route.kind === "passthrough") return ownDialectOf(surface);
  return route.dialect;
}

/**
 * The dialects this provider can be reached in — the vendor's own interfaces.
 *
 * Derived from the routes in custom mode, and declared in preset mode (where
 * the upstream is stated once and the routes follow from it).
 */
export function dialectsOf(routes: SurfaceRoutes): Dialect[] {
  const seen: Dialect[] = [];
  for (const surface of ROUTE_SURFACES) {
    const dialect = targetDialect(routes[surface], surface);
    if (dialect && !seen.includes(dialect)) seen.push(dialect);
  }
  return seen;
}

/**
 * Read a stored route table.
 *
 * Malformed entries are skipped rather than half-applied; the editor is where
 * a broken table is reported.
 */
export function parseRoutes(raws: readonly string[] | null | undefined): SurfaceRoutes | null {
  if (!raws || raws.length === 0) return null;
  const out = emptyRoutes();
  let found = false;
  for (const raw of raws) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object") continue;
    const entry = parsed as { surface?: unknown; kind?: unknown; dialect?: unknown };
    if (typeof entry.surface !== "string") continue;
    if (!(ROUTE_SURFACES as readonly string[]).includes(entry.surface)) continue;
    const surface = entry.surface as SurfaceId;
    if (entry.kind === "unsupported") {
      out[surface] = { kind: "unsupported" };
      found = true;
    } else if (entry.kind === "passthrough") {
      out[surface] = { kind: "passthrough" };
      found = true;
    } else if (entry.kind === "route" && isDialect(entry.dialect)) {
      out[surface] = { kind: "route", dialect: entry.dialect };
      found = true;
    }
  }
  return found ? out : null;
}

export function isDialect(value: unknown): value is Dialect {
  return value === "chat" || value === "responses" || value === "anthropic" || value === "gemini";
}

/**
 * The stored form of a route table: one JSON document per surface.
 *
 * **All four surfaces are written, including the ones that are not served.**
 *
 * The stored form is complete: four entries, always, and "not served" is one
 * of the answers rather than the absence of an answer.
 */
export function serializeRoutes(routes: SurfaceRoutes): string[] {
  const out: string[] = [];
  for (const surface of ROUTE_SURFACES) {
    const route: SurfaceRoute = routes[surface] ?? { kind: "unsupported" };
    out.push(
      JSON.stringify(
        route.kind === "route" ? { surface, ...route } : { surface, kind: route.kind },
      ),
    );
  }
  return out;
}

/**
 * The routes a writer's words resolve to.
 *
 *   - `passthrough` — each declared client surface forwards natively.
 *   - `preset`      — native where the vendor speaks the dialect, translated
 *                     to the first declared dialect otherwise.
 *   - `custom`      — the explicit per-surface table.
 *
 * Null means the writer said nothing about the routing at all, so the caller
 * keeps the row's current answer.
 */
export function resolveRoutes(input: {
  /** The table the writer gave. Undefined means the writer said nothing about it. */
  routes?: readonly string[] | null;
  /** The mode the writer gave. Undefined means the writer said nothing about it. */
  protocolMode?: ProtocolMode | null;
  /** The dialects the writer gave (preset mode reads them). */
  upstreamDialects?: readonly string[] | null;
}): SurfaceRoutes | null {
  if (input.protocolMode === "passthrough") {
    return passthroughRoutes((input.upstreamDialects ?? []).filter(isDialect));
  }
  if (input.protocolMode === "preset") {
    const dialects = (input.upstreamDialects ?? []).filter(isDialect);
    return presetRoutes(dialects.length > 0 ? dialects : ["chat"]);
  }
  if (input.protocolMode === "custom") {
    const stored = parseRoutes(input.routes ?? null);
    return stored ?? presetRoutes(["chat"]);
  }
  if (input.routes !== undefined && input.routes !== null) {
    return parseRoutes(input.routes);
  }
  return null;
}

/**
 * The routes of a provider in passthrough mode.
 *
 * Only the matching declared client surfaces are served — each in its own
 * protocol, forwarded as it arrived. Declaring one dialect therefore makes a
 * chat-only vendor answer Chat Completions natively and nothing else; it does
 * not pretend to speak the other three. No declared dialect means nothing is
 * answered, matching the editor's warning.
 */
export function passthroughRoutes(dialects: readonly Dialect[] = []): SurfaceRoutes {
  const out = emptyRoutes();
  for (const surface of ROUTE_SURFACES) {
    if (dialects.includes(ownDialectOf(surface))) {
      out[surface] = { kind: "passthrough" };
    }
  }
  return out;
}

/**
 * The routes a preset-mode provider means, given the dialects its vendor
 * speaks.
 *
 * A surface is served natively when the vendor speaks that dialect, and by
 * translation to the first declared dialect when it does not. That is the whole
 * of "只要支持这四种协议的其中一种就可以正常连接": one declaration, and every
 * surface finds a way through.
 */
export function presetRoutes(dialects: readonly Dialect[]): SurfaceRoutes {
  const out = emptyRoutes();
  if (dialects.length === 0) return out;
  for (const surface of ROUTE_SURFACES) {
    const own = ownDialectOf(surface);
    if (dialects.includes(own)) {
      out[surface] = { kind: "passthrough" };
    } else {
      out[surface] = { kind: "route", dialect: dialects[0] };
    }
  }
  return out;
}

/** The routes a provider row means, from its stored mode and declaration. */
export function routesOf(provider: {
  protocolMode?: string | null;
  surfaceRoutes?: readonly string[] | null;
  upstreamDialects?: readonly string[] | null;
}): SurfaceRoutes {
  const stored = parseRoutes(provider.surfaceRoutes);
  const dialects = (provider.upstreamDialects ?? []).filter(isDialect);
  const mode = normalizeProtocolMode(provider.protocolMode);
  if (mode === "passthrough") return passthroughRoutes(dialects);
  if (mode === "preset") return presetRoutes(dialects.length > 0 ? dialects : ["chat"]);
  if (stored) return stored;
  return presetRoutes(["chat"]);
}

/**
 * Whether a provider answers a surface at all.
 *
 * The candidate filter the surfaces use: a provider that does not serve this
 * surface is not a candidate for it, whatever the model mapping says.
 */
export function servesSurface(
  provider: Parameters<typeof routesOf>[0],
  surface: SurfaceId,
): boolean {
  return routesOf(provider)[surface].kind !== "unsupported";
}

/** The dialect a provider answers a surface in, or null when it does not. */
export function dialectForSurface(
  provider: Parameters<typeof routesOf>[0],
  surface: SurfaceId,
): Dialect | null {
  return targetDialect(routesOf(provider)[surface], surface);
}

/**
 * How a vendor wants its key.
 *
 * Almost every vendor takes `Authorization: Bearer <key>`. **Google's own API
 * takes the key in `x-goog-api-key`, raw** — no `Bearer` in front of it — and
 * a request that carries only the Bearer form is refused.
 */
export type UpstreamKeyCarrier = "bearer" | "x-goog-api-key";

/**
 * Whether this row's vendor speaks Google's own API.
 *
 * True when any surface is answered in **Gemini**'s dialect — which is the
 * only thing about a vendor that decides how its key travels and where its
 * model list lives.
 */
export function speaksGemini(routes: SurfaceRoutes): boolean {
  for (const surface of ROUTE_SURFACES) {
    if (targetDialect(routes[surface], surface) === "gemini") return true;
  }
  return false;
}

/**
 * How a row's key travels upstream, read off the row's own routing.
 *
 * A row that answers any surface in **Gemini**'s dialect is a row whose vendor
 * speaks Google's API, and that vendor takes its key in `x-goog-api-key`.
 * Everything else takes `Bearer`.
 */
export function keyCarrierOfRoutes(routes: SurfaceRoutes): UpstreamKeyCarrier {
  return speaksGemini(routes) ? "x-goog-api-key" : "bearer";
}

/**
 * Where a row's model list lives.
 *
 * Google's base URL already carries the version (`.../v1beta`), so its list is
 * at `/models` — asking for `/v1/models` there is a 404 that reads as "this
 * vendor has no model list".
 */
export function modelListPathOf(routes: SurfaceRoutes): string {
  return speaksGemini(routes) ? "/models" : "/v1/models";
}
