/**
 * src/lib/admin/provider-payload.ts
 *
 * The one place a provider's form values become a request body.
 *
 * The protocol model is the new three-mode one:
 *
 *   - `preset`      — declare upstream dialects; all client surfaces are routed
 *                     automatically.
 *   - `custom`      — explicit per-surface route table + optional text specs.
 *   - `passthrough` — every surface forwarded in its own vocabulary.
 *
 * The create modal and the edit modal share this builder so they cannot drift.
 */
import { rowsToPayload, type ProviderModelRow } from "@/app/(admin)/admin/providers/model-rows";
import { parseNumberShorthand } from "@/lib/format/number";
import {
  isDialect,
  routesOf,
  serializeRoutes,
  type Dialect,
  type ProtocolMode,
  type SurfaceRoutes,
} from "@/lib/protocol/surface-routes";

/** The stored shape the edit form reads back. */
export interface ProviderRecord {
  name: string;
  kind: string;
  baseUrl: string | null;
  modelMapping: Record<string, string>;
  modelConfigs: Record<string, unknown>;
  enabled: boolean;
  priority?: number;
  headers?: Record<string, string> | null;
  anthropicBaseUrl?: string | null;
  textSpecs?: string[];
  surfaceRoutes?: string[];
  protocolMode?: string | null;
  upstreamDialects?: string[];
  realtimeUrl?: string | null;
}

/** Everything the form holds, as strings where the inputs are strings. */
export interface ProviderFormValues {
  name: string;
  kind: string;
  baseUrl: string;
  apiKey: string;
  priority: string;
  enabled: boolean;
  headers: string;
  anthropicBaseUrl: string;
  modelRows: ProviderModelRow[];
  textSpecs: string[];
  protocolMode: ProtocolMode;
  /** The dialects the vendor's own API speaks. Preset mode reads it. */
  upstreamDialects: Dialect[];
  /** Explicit per-surface routes for custom mode. */
  routes: SurfaceRoutes;
  /** Optional OpenAI Realtime WebSocket address. */
  realtimeUrl: string;
}

export interface ProviderPayload {
  name: string;
  kind: string;
  baseUrl: string | null;
  apiKey?: string;
  priority: number;
  enabled: boolean;
  headers?: Record<string, string>;
  anthropicBaseUrl: string | null;
  modelMapping: Record<string, string>;
  modelConfigs: Record<string, unknown>;
  textSpecs: string[];
  protocolMode: ProtocolMode;
  upstreamDialects: Dialect[];
  surfaceRoutes: string[];
  realtimeUrl: string | null;
}

export interface ProviderPayloadOptions {
  nameFallback?: string;
  apiKey?: string;
}

/** `Name: value` per line, blank lines ignored. */
export function parseHeaders(text: string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const k = line.slice(0, idx).trim();
    const v = line.slice(idx + 1).trim();
    if (k && v) out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Build the request body. */
export function buildProviderPayload(
  values: ProviderFormValues,
  options: ProviderPayloadOptions = {},
): ProviderPayload {
  const { modelMapping, modelConfigs } = rowsToPayload(values.modelRows);
  const { name, kind, baseUrl, apiKey, priority, enabled, headers } = values;

  return {
    name: name || options.nameFallback || "",
    kind,
    baseUrl: baseUrl || null,
    ...(apiKey ? { apiKey: options.apiKey ?? apiKey } : {}),
    priority: parseNumberShorthand(priority) ?? 0,
    enabled,
    ...(parseHeaders(headers) ? { headers: parseHeaders(headers) } : {}),
    anthropicBaseUrl: values.anthropicBaseUrl.trim() || null,
    modelMapping,
    modelConfigs,
    textSpecs: values.textSpecs,
    protocolMode: values.protocolMode,
    upstreamDialects: values.upstreamDialects,
    // Always the effective table: for preset/passthrough it is derived, for
    // custom it is what the operator wrote.
    surfaceRoutes: serializeRoutes(values.routes),
    realtimeUrl: values.realtimeUrl.trim() || null,
  };
}

/** The routes a stored row means under the current protocol model. */
export function routesFromProvider(provider: ProviderRecord): SurfaceRoutes {
  return routesOf(provider);
}

export function headersToText(headers: Record<string, string> | null | undefined): string {
  if (!headers) return "";
  return Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
}

export function upstreamDialectsFromProvider(provider: ProviderRecord): Dialect[] {
  return (provider.upstreamDialects ?? []).filter(isDialect);
}
