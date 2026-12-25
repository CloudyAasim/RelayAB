/**
 * src/lib/db/providers.ts
 *
 * Repository for upstream `Provider` entities.
 *
 * Backed by the single SQLite file managed in `sqlite.ts`. The Redis version
 * enumerated providers with a cursor SCAN over `relay:provider:*` and then
 * issued one pipelined HGETALL per matched key; the same "read them all" need
 * here is a single SELECT, so the whole provider set costs one statement
 * instead of a round trip per provider.
 *
 *   TABLE providers → one row per upstream vendor.
 *
 * Structured columns (`model_mapping`, `model_configs`, `headers`) hold JSON
 * text and are re-parsed by the shared `rowToProvider`, which also runs the
 * row through `ProviderSchema`. That replaces the hand-written
 * `hashToProvider` deserialiser the Redis version needed — every hash field
 * came back as a string, so booleans had to be sniffed as "1"/"true"/"on" and
 * empty strings had to be re-mapped to null. Typed columns make that class of
 * bug unrepresentable.
 */
import {
  ProviderSchema,
  providerFaces,
  type Provider,
  type ProviderKind,
  type ModelConfig,
  type ModelConfigPatch,
} from "./types";
import { revalidateTag, unstable_cache } from "next/cache";
import {
  getAll,
  getDb,
  getOne,
  pruneUnknownModels,
  rowToProvider,
  run,
  toDbBool,
  withTransaction,
} from "./sqlite";
import { encryptSecret } from "../crypto/secrets";
import { generateId } from "../crypto/hashing";
import {
  derivedFaceFlags,
  isDialect,
  parseRoutes,
  passthroughRoutes,
  presetRoutes,
  resolveRoutes,
  serializeRoutes,
  type Dialect,
  type ProtocolMode,
} from "../protocol/surface-routes";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class ProviderNotFoundError extends Error {
  constructor(public readonly providerId: string) {
    super(`Provider not found: ${providerId}`);
    this.name = "ProviderNotFoundError";
  }
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export interface CreateProviderInput {
  name: string;
  kind: ProviderKind;
  baseUrl?: string | null;
  apiKey: string;
  modelMapping?: Record<string, string>;
  /**
   * Typed from the schema that validates it, not spelled out again.
   *
   * Spelled out here this block was the sixth copy of the same field list, and
   * copies drift: this one had already lost `reasoningLevels` while every route
   * that writes through it still offers the field. A field the repository
   * cannot name is a field it drops.
   */
  modelConfigs?: Record<string, ModelConfigPatch>;
  enabled?: boolean;
  priority?: number;
  headers?: Record<string, string>;
  /** Base URL for the Anthropic surface; empty derives it from `baseUrl`. */
  anthropicBaseUrl?: string | null;
  /**
   * One protocol document per compatibility interface. Only custom mode
   * applies them; an empty list is the default.
   */
  textSpecs?: string[];
  /** Which protocol mode is in effect. */
  protocolMode?: ProtocolMode;
  /** The dialects the vendor's own API speaks. Preset mode reads it. */
  upstreamDialects?: Dialect[];
  /** Explicit per-surface routes for custom mode. */
  surfaceRoutes?: string[];
  /** Optional WebSocket address for OpenAI Realtime passthrough. */
  realtimeUrl?: string | null;
}

export interface UpdateProviderInput {
  name?: string;
  kind?: ProviderKind;
  baseUrl?: string | null;
  apiKey?: string;
  modelMapping?: Record<string, string>;
  modelConfigs?: Record<string, ModelConfigPatch>;
  enabled?: boolean;
  priority?: number;
  headers?: Record<string, string>;
  anthropicBaseUrl?: string | null;
  /**
   * One protocol document per compatibility interface. An empty list is the
   * default and means "forward the client's request as sent" — which is also how
   * every protocol is removed.
   */
  textSpecs?: string[];
  /** Which protocol mode is in effect. */
  protocolMode?: ProtocolMode;
  /** The dialects the vendor's own API speaks. Preset mode reads it. */
  upstreamDialects?: Dialect[];
  /** Explicit per-surface routes for custom mode. */
  surfaceRoutes?: string[];
  /** Optional WebSocket address for OpenAI Realtime passthrough. */
  realtimeUrl?: string | null;
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

export async function createProvider(input: CreateProviderInput): Promise<Provider> {
  const id = generateId();
  const now = new Date().toISOString();
  const encryptedApiKey = encryptSecret(input.apiKey);
  // New providers default to raw passthrough, the compatibility-first mode.
  // A caller that hands over an explicit route table or parameter rules means
  // custom mode even when it did not also spell out the mode.
  const protocolMode: ProtocolMode =
    input.protocolMode ??
    (input.surfaceRoutes !== undefined || (input.textSpecs?.length ?? 0) > 0
      ? "custom"
      : "passthrough");
  // With no dialect declared, a provider still defaults to the protocol its
  // kind names — an Anthropic row is native Anthropic, not a Chat vendor.
  const defaultDialects: Dialect[] =
    input.kind === "anthropic" ? ["anthropic"] : input.kind === "gemini" ? ["gemini"] : ["chat"];
  const upstreamDialects = (input.upstreamDialects ?? defaultDialects).filter(isDialect);
  const routes =
    resolveRoutes({
      protocolMode,
      upstreamDialects,
      routes: input.surfaceRoutes,
    }) ?? presetRoutes(["chat"]);
  // The legacy columns remain in the table for older readers; they are derived
  // from the route table and never read back into the entity.
  const flags = derivedFaceFlags(routes);

  const provider: Provider = ProviderSchema.parse({
    id,
    name: input.name,
    kind: input.kind,
    baseUrl: input.baseUrl ?? null,
    encryptedApiKey,
    modelMapping: input.modelMapping ?? {},
    modelConfigs: input.modelConfigs ?? {},
    enabled: input.enabled ?? true,
    priority: input.priority ?? 1,
    headers: input.headers ?? {},
    anthropicBaseUrl: input.anthropicBaseUrl ?? null,
    textSpecs: input.textSpecs ?? [],
    protocolMode,
    upstreamDialects,
    surfaceRoutes: serializeRoutes(routes),
    realtimeUrl: input.realtimeUrl?.trim() || null,
    createdAt: now,
    updatedAt: now,
  });

  run(
    `INSERT INTO providers
       (id, name, kind, base_url, encrypted_api_key, model_mapping,
        model_configs, enabled, priority, headers, upstream_format,
        openai_enabled, anthropic_enabled, anthropic_base_url, anthropic_mode,
        text_specs, active_mode, surface_routes, protocol_mode,
        upstream_dialects, realtime_url, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      provider.id,
      provider.name,
      provider.kind,
      provider.baseUrl ?? null,
      provider.encryptedApiKey,
      JSON.stringify(provider.modelMapping),
      JSON.stringify(provider.modelConfigs ?? {}),
      toDbBool(provider.enabled),
      provider.priority,
      JSON.stringify(provider.headers ?? {}),
      flags.upstreamFormat,
      toDbBool(flags.openaiEnabled),
      toDbBool(flags.anthropicEnabled),
      provider.anthropicBaseUrl ?? null,
      flags.anthropicMode,
      JSON.stringify(provider.textSpecs ?? []),
      null,
      JSON.stringify(provider.surfaceRoutes ?? []),
      provider.protocolMode,
      JSON.stringify(provider.upstreamDialects ?? []),
      provider.realtimeUrl ?? null,
      provider.createdAt,
      provider.updatedAt,
    ],
  );

  revalidateTag("providers");

  return provider;
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

/** Look up a provider by id. Returns null if not found. */
export async function getProviderById(id: string): Promise<Provider | null> {
  if (!id) return null;
  return getOne("SELECT * FROM providers WHERE id = ?", [id], rowToProvider);
}

/**
 * Un-cached provider read: one indexed SELECT.
 *
 * Ordering is the same contract the Redis version had to build in JS after
 * collecting SCAN results — priority ascending, then name — because callers
 * pick the first match when routing a model. Only the tiebreak between equal
 * priorities differs: SQLite compares `name` by code point where the old code
 * used `localeCompare`, so non-ASCII display names may order differently.
 * `priority` still decides which provider actually serves a request.
 */
function readProviders(enabledOnly: boolean): Provider[] {
  return getAll(
    enabledOnly
      ? "SELECT * FROM providers WHERE enabled = 1 ORDER BY priority ASC, name ASC"
      : "SELECT * FROM providers ORDER BY priority ASC, name ASC",
    [],
    rowToProvider,
  );
}

/**
 * `listProviders` sits on the hot path of every proxied request (it resolves
 * which upstream serves a model). Provider config changes rarely, so the
 * `unstable_cache` wrapper and the `providers` tag that create/update/delete
 * already fire are kept as they are — they cost nothing over a local file and
 * still absorb the repeated calls made while picking a failover target.
 */
const listProvidersCached = unstable_cache(
  async (enabledOnly: boolean) => readProviders(enabledOnly),
  ["relayab:listProviders"],
  { tags: ["providers"], revalidate: 60 },
);

/** List all providers (sorted by priority ascending, then by name). */
export async function listProviders(opts: {
  enabledOnly?: boolean;
} = {}): Promise<Provider[]> {
  return listProvidersCached(Boolean(opts.enabledOnly));
}

/**
 * The same rows, read straight from the database — no `unstable_cache`.
 *
 * **Writers must use this.** Reading through the cache inside the request that
 * then creates a row fills the cache with the state *before* the write, and
 * `revalidateTag("providers")` cannot undo that: Next re-stores what the
 * request already saw. That is exactly the cold-start symptom where bootstrap
 * had created the provider and the list still answered "empty" for the whole
 * `revalidate: 60` window — `scripts/smoke-local.sh` caught it as
 * "provider rate configured" failing about two runs in three.
 */
export async function listProvidersFresh(opts: {
  enabledOnly?: boolean;
} = {}): Promise<Provider[]> {
  return readProviders(Boolean(opts.enabledOnly));
}

/**
 * Find providers that can serve the given client-visible model.
 *
 * The Redis version SCANned every provider and then tested `clientModel in
 * modelMapping` row by row. There is no index to make that selective — the
 * mapping is a JSON object read whole and written whole — so the same
 * "load the enabled set, filter it" shape is kept deliberately: provider
 * count is small, and routing already needs the full row to build the
 * upstream request. Row order is the priority order from `listProviders`.
 */
export async function findProvidersForModel(clientModel: string): Promise<Provider[]> {
  const all = await listProviders({ enabledOnly: true });
  return all.filter((p) => clientModel in p.modelMapping);
}

/**
 * Providers that can serve `clientModel` on the OpenAI-facing endpoints
 * (`/v1/chat/completions`, `/v1/responses`).
 *
 * A provider whose route table answers no OpenAI-shaped surface is excluded
 * here even though it still maps the model on its Anthropic face.
 */
export async function findOpenAIProvidersForModel(clientModel: string): Promise<Provider[]> {
  const all = await findProvidersForModel(clientModel);
  return all.filter((p) => providerFaces(p).openai !== null);
}

/**
 * The OpenAI-facing providers for a model, read without the cache.
 *
 * The same rows as {@link findOpenAIProvidersForModel}, read the other way.
 * The cached reader needs a request to live in — the cache is a request scope,
 * and calling it outside one throws — and the realtime bridge is called from
 * the custom server's upgrade handler, which is not a request. It is the one
 * caller outside a request, and it is the reason this exists.
 */
export function findOpenAIProvidersForModelUncached(clientModel: string): Provider[] {
  return readProviders(true).filter(
    (p) => clientModel in p.modelMapping && providerFaces(p).openai !== null,
  );
}

/**
 * Providers that can serve `clientModel` on the Anthropic Messages surface.
 *
 * The key, model mapping and model configs come from the same row as the
 * OpenAI face, so a vendor configured once serves both protocols.
 */
export async function findAnthropicProvidersForModel(clientModel: string): Promise<Provider[]> {
  const all = await findProvidersForModel(clientModel);
  return all.filter((p) => providerFaces(p).anthropic !== null);
}

/** Find providers of a given kind. */
export async function findProvidersByKind(kind: ProviderKind): Promise<Provider[]> {
  const all = await listProviders({ enabledOnly: true });
  return all.filter((p) => p.kind === kind);
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

/**
 * Apply a partial patch to a provider. Returns the updated provider, or null
 * if not found.
 *
 * The merge is a read-modify-write, so it runs inside one IMMEDIATE
 * transaction: the Redis version did HGETALL → HSET with nothing holding a
 * lock between the two, and two concurrent admin edits could drop one of the
 * changes. Nested callers join the surrounding transaction instead of failing.
 */
export async function updateProvider(
  id: string,
  patch: UpdateProviderInput,
): Promise<Provider | null> {
  return withTransaction(async () => {
    const existing = await getProviderById(id);
    if (!existing) return null;

    const encryptedApiKey = patch.apiKey
      ? encryptSecret(patch.apiKey)
      : existing.encryptedApiKey;

    // Sending only a route table is the old writer's way of saying "custom".
    const protocolMode: ProtocolMode =
      patch.protocolMode ??
      (patch.surfaceRoutes !== undefined && patch.upstreamDialects === undefined
        ? "custom"
        : existing.protocolMode);
    const upstreamDialects =
      patch.upstreamDialects === undefined
        ? (existing.upstreamDialects ?? []).filter(isDialect)
        : patch.upstreamDialects.filter(isDialect);
    let routes;
    if (protocolMode === "passthrough") {
      routes = passthroughRoutes(upstreamDialects);
    } else if (protocolMode === "preset") {
      routes = presetRoutes(upstreamDialects.length > 0 ? upstreamDialects : ["chat"]);
    } else {
      const stored =
        patch.surfaceRoutes !== undefined
          ? parseRoutes(patch.surfaceRoutes)
          : parseRoutes(existing.surfaceRoutes ?? []);
      routes = stored ?? presetRoutes(["chat"]);
    }
    const flags = derivedFaceFlags(routes);

    const merged: Provider = ProviderSchema.parse({
      ...existing,
      name: patch.name ?? existing.name,
      kind: patch.kind ?? existing.kind,
      baseUrl: patch.baseUrl === undefined ? existing.baseUrl : patch.baseUrl,
      encryptedApiKey,
      modelMapping: patch.modelMapping ?? existing.modelMapping,
      modelConfigs: patch.modelConfigs ?? existing.modelConfigs,
      enabled: patch.enabled === undefined ? existing.enabled : patch.enabled,
      priority: patch.priority ?? existing.priority,
      headers: patch.headers ?? existing.headers,
      anthropicBaseUrl:
        patch.anthropicBaseUrl === undefined
          ? existing.anthropicBaseUrl
          : patch.anthropicBaseUrl,
      textSpecs: patch.textSpecs ?? existing.textSpecs ?? [],
      protocolMode,
      upstreamDialects,
      surfaceRoutes: serializeRoutes(routes),
      realtimeUrl:
        patch.realtimeUrl === undefined
          ? existing.realtimeUrl ?? null
          : patch.realtimeUrl?.trim() || null,
      updatedAt: new Date().toISOString(),
    });

    run(
      `UPDATE providers SET
         name = ?, kind = ?, base_url = ?, encrypted_api_key = ?,
         model_mapping = ?, model_configs = ?, enabled = ?, priority = ?,
         headers = ?, upstream_format = ?, openai_enabled = ?,
         anthropic_enabled = ?, anthropic_base_url = ?, anthropic_mode = ?,
         text_specs = ?, active_mode = ?, surface_routes = ?, protocol_mode = ?,
         upstream_dialects = ?, realtime_url = ?, updated_at = ?
       WHERE id = ?`,
      [
        merged.name,
        merged.kind,
        merged.baseUrl,
        merged.encryptedApiKey,
        JSON.stringify(merged.modelMapping),
        JSON.stringify(merged.modelConfigs ?? {}),
        toDbBool(merged.enabled),
        merged.priority,
        JSON.stringify(merged.headers ?? {}),
        flags.upstreamFormat,
        toDbBool(flags.openaiEnabled),
        toDbBool(flags.anthropicEnabled),
        merged.anthropicBaseUrl,
        flags.anthropicMode,
        JSON.stringify(merged.textSpecs ?? []),
        null,
        JSON.stringify(merged.surfaceRoutes ?? []),
        merged.protocolMode,
        JSON.stringify(merged.upstreamDialects ?? []),
        merged.realtimeUrl ?? null,
        merged.updatedAt,
        id,
      ],
    );

    pruneUnknownModels(getDb());
    revalidateTag("providers");

    return merged;
  });
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

/**
 * Hard-delete a provider. Returns false if it did not exist.
 *
 * The delete and the grant prune share a transaction: the provider's models
 * stop existing the moment its row does, so a failure between the two would
 * leave grants pointing at a catalogue that no longer has them — the orphan
 * state this prune exists to remove.
 */
export async function deleteProvider(id: string): Promise<boolean> {
  return withTransaction(async () => {
    // The row count of the DELETE is the existence check the Redis version got
    // from a separate HGETALL, so a miss neither writes nor revalidates.
    const removed = run("DELETE FROM providers WHERE id = ?", [id]);
    if (removed === 0) return false;

    pruneUnknownModels(getDb());

    // Revalidate the providers cache
    revalidateTag("providers");

    return true;
  });
}

// ---------------------------------------------------------------------------
// Model Config helpers
// ---------------------------------------------------------------------------

/**
 * These read from the entity the caller already holds, not from the database:
 * the proxy resolves a provider, reads its config, and uses it to build the
 * upstream call — a second query would be a pure round trip.
 */

export function getModelConfig(
  provider: Provider,
  clientModelId: string
): ModelConfig | undefined {
  return provider.modelConfigs?.[clientModelId];
}

export function getModelCreditCost(
  provider: Provider,
  clientModelId: string
): {
  inputCost: number;
  outputCost: number;
  /** Resolved, so a caller never has to re-implement the unset fallback. */
  cachedInputCost: number;
  cacheWriteCost: number;
} {
  const config = provider.modelConfigs?.[clientModelId];
  if (!config) {
    return {
      inputCost: 0,
      outputCost: 0,
      cachedInputCost: 0,
      cacheWriteCost: 0,
    };
  }
  return {
    inputCost: config.inputCost,
    outputCost: config.outputCost,
    // Unset means "the same as input", which is the safe answer for a
    // model row written before caching existed.
    cachedInputCost: config.cachedInputCost ?? config.inputCost,
    cacheWriteCost: config.cacheWriteCost ?? config.inputCost,
  };
}

export function getModelContextLength(
  provider: Provider,
  clientModelId: string
): number {
  return provider.modelConfigs?.[clientModelId]?.contextLength ?? 128000;
}
