/**
 * src/lib/assistant/provider-routing.ts
 *
 * A provider's routing, in the shape both the assistant and the administrator
 * read it.
 */
import { SURFACES } from "@/lib/protocol/text-specs";
import {
  normalizeProtocolMode,
  passthroughRoutes,
  presetRoutes,
  resolveRoutes,
  routesOf,
  type Dialect,
  type ProtocolMode,
  type SurfaceRoutes,
} from "@/lib/protocol/surface-routes";
import type { Provider } from "@/lib/db/types";

/** One client interface, and what happens to a request that arrives there. */
export interface DescribedRoute {
  endpoint: string;
  answer: "unsupported" | "passthrough" | "route";
  dialect: string | null;
}

/** The route table, one entry per client interface. */
export function describeRoutes(routes: SurfaceRoutes): DescribedRoute[] {
  return SURFACES.map((surface) => {
    const route = routes[surface.id];
    if (route.kind === "unsupported") {
      return { endpoint: surface.clientPath, answer: "unsupported", dialect: null };
    }
    if (route.kind === "passthrough") {
      return { endpoint: surface.clientPath, answer: "passthrough", dialect: null };
    }
    return { endpoint: surface.clientPath, answer: "route", dialect: route.dialect };
  });
}

/** The routing a patch would leave behind. */
export function routesAfterPatch(
  provider: Provider,
  patch: Record<string, unknown>,
): SurfaceRoutes | null {
  if (
    patch.surfaceRoutes === undefined &&
    patch.protocolMode === undefined &&
    patch.upstreamDialects === undefined
  ) {
    return null;
  }
  const mode = normalizeProtocolMode(patch.protocolMode ?? provider.protocolMode, {
    hasRoutes: (provider.surfaceRoutes ?? []).length > 0,
    upstreamDialects: provider.upstreamDialects,
  }) as ProtocolMode;
  if (mode === "passthrough") return passthroughRoutes();
  if (mode === "preset") {
    const dialects = (
      (patch.upstreamDialects as Dialect[] | undefined) ?? provider.upstreamDialects ?? []
    ).filter((d): d is Dialect =>
      d === "chat" || d === "responses" || d === "anthropic" || d === "gemini",
    );
    return presetRoutes(dialects.length > 0 ? dialects : ["chat"]);
  }
  return (
    resolveRoutes({
      protocolMode: "custom",
      routes: (patch.surfaceRoutes as string[] | undefined) ?? provider.surfaceRoutes,
    }) ?? routesOf(provider)
  );
}

/** The row's current routing. */
export function routesOfProvider(provider: Provider): SurfaceRoutes {
  return routesOf(provider);
}
