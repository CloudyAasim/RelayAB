/**
 * src/lib/db/media-providers.ts
 *
 * Repository for **media providers** — vendors that serve image / video /
 * audio / music. They are deliberately a separate entity from chat providers:
 * the request shape, the parameters and the billing unit are all different,
 * and the whole point of the media adapter protocol is that a provider is a
 * base URL + a set of declarative specs, not code.
 *
 * Schema:
 *   TABLE media_providers → one row per provider, `models`/`specs` as JSON text
 *
 * Improvements over the Redis version this replaces:
 * - The `relay:media-provider:index` SET is gone. Maintaining a side index on
 *   every write (SADD on create, SREM on delete) was the only thing keeping it
 *   in step with the record hashes, and it could drift: a crash between the
 *   HSET and the SADD left a provider invisible to `listMediaProviders` with no
 *   way to discover it. A plain `SELECT` cannot drift.
 * - `listMediaProviders` is one query instead of N round trips. It used to
 *   SMEMBERS the index and then HGETALL every id in parallel.
 * - The sort by priority is now part of the query, so it applies to *every*
 *   call. The Redis version only sorted on the unfiltered path and returned
 *   `enabledOnly` results in raw set order.
 * - Reading no longer needs a defensive `hashTo*` deserialiser; the Upstash
 *   client auto-parses JSON-looking hash values, so a single field could come
 *   back as an object, a string or the number 1, and the entity had to accept
 *   all three. `rowToMediaProvider` sees one canonical column type per field.
 * - A corrupt `models`/`specs` column can no longer make an entire provider
 *   vanish from every list, because a row that fails to decode used to be
 *   dropped by the per-record `try/catch`.
 *
 * Specs are validated with `parseMediaSpec` on every write, so a broken spec is
 * rejected in the admin panel rather than on a live request.
 */
import { encryptSecret } from "../crypto/secrets";
import { generateId } from "../crypto/hashing";
import {
  getAll,
  getDb,
  getOne,
  pruneUnknownModels,
  rowToMediaProvider,
  run,
  toDbBool,
  withTransaction,
} from "./sqlite";
import {
  MEDIA_PROVIDER_ACCEPTED_MODES,
  MEDIA_PROVIDER_MODES,
  isPassthroughMode,
  normalizeMediaProviderMode,
  parseMediaSpec,
  validateMediaSpecs,
  type MediaCapability,
  type MediaProvider,
  type MediaProviderMode,
  type MediaSpec,
  type PublicMediaProvider,
} from "../media/spec";
import { MEDIA_TEMPLATES, normalizeMediaTemplateId } from "../media/seeds";
import { compareText } from "../utils";

export interface CreateMediaProviderInput {
  name: string;
  baseUrl: string;
  apiKey: string;
  enabled?: boolean;
  priority?: number;
  /** Defaults to `custom`. */
  mode?: MediaProviderMode;
  /** Built-in template id when `mode` is `preset`. */
  presetId?: string;
  /** Path prefixes `passthrough` may forward; empty = no limit. */
  passthroughPaths?: string[];
  models?: MediaProvider["models"];
  specs?: unknown[];
}

export interface UpdateMediaProviderInput {
  name?: string;
  baseUrl?: string;
  apiKey?: string;
  enabled?: boolean;
  priority?: number;
  mode?: MediaProviderMode;
  presetId?: string;
  passthroughPaths?: string[];
  models?: MediaProvider["models"];
  specs?: unknown[];
}

/**
 * Validate and normalize the mode, preset and path allowlist.
 *
 *   - `preset`      — needs a known built-in template id; specs come from it.
 *   - `custom`      — specs are written by the operator; paths are ignored.
 *   - `passthrough` — vendor paths are forwarded; paths narrow the allowlist.
 */
export function normalizeProviderMode(
  mode: MediaProviderMode | undefined,
  paths: string[] | undefined,
  presetId?: string,
): { mode: MediaProviderMode; presetId: string; passthroughPaths: string[] } {
  const raw = mode ?? "custom";
  // Legacy spellings stay readable, but a typo must never silently land on
  // `custom` and quietly disable the passthrough the operator just set up.
  if (!MEDIA_PROVIDER_ACCEPTED_MODES.includes(raw as string)) {
    throw new MediaProviderValidationError([
      `mode must be one of: ${MEDIA_PROVIDER_MODES.join(", ")}`,
    ]);
  }
  const resolved = normalizeMediaProviderMode(raw);
  const cleaned = (paths ?? [])
    .map((value) => value.trim())
    .filter((value) => value.length > 0);

  if (resolved === "passthrough") {
    for (const prefix of cleaned) {
      if (!prefix.startsWith("/")) {
        throw new MediaProviderValidationError([`path prefix "${prefix}" must start with /`]);
      }
      if (prefix.includes("..") || prefix.includes("\\") || prefix.includes("?") || prefix.includes("#")) {
        throw new MediaProviderValidationError([`path prefix "${prefix}" is not a plain path`]);
      }
    }
    return { mode: "passthrough", presetId: "", passthroughPaths: [...new Set(cleaned)] };
  }

  if (resolved === "preset") {
    const id = normalizeMediaTemplateId(presetId ?? "");
    if (!id || !MEDIA_TEMPLATES[id]) {
      throw new MediaProviderValidationError([
        `presetId must be one of: ${Object.keys(MEDIA_TEMPLATES).join(", ")}`,
      ]);
    }
    return { mode: "preset", presetId: id, passthroughPaths: [] };
  }

  return { mode: "custom", presetId: "", passthroughPaths: [] };
}

export class MediaProviderValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super("Invalid media provider configuration");
    this.name = "MediaProviderValidationError";
  }
}

function toPublic(provider: MediaProvider): PublicMediaProvider {
  const { encryptedApiKey: _unused, ...rest } = provider;
  void _unused;
  return rest;
}

export function toPublicMediaProvider(provider: MediaProvider): PublicMediaProvider {
  return toPublic(provider);
}

function parseSpecs(raw: unknown[]): MediaSpec[] {
  // Cross-spec rules (no two unscoped specs for the same capability) live in
  // `validateMediaSpecs`, so a provider cannot be saved in a state where one
  // spec silently shadows another.
  const { errors } = validateMediaSpecs(raw);
  if (errors.length > 0) throw new MediaProviderValidationError(errors);
  const out: MediaSpec[] = [];
  raw.forEach((entry) => {
    const parsed = parseMediaSpec(entry);
    if (parsed.ok) out.push(parsed.spec);
  });
  return out;
}

export async function createMediaProvider(
  input: CreateMediaProviderInput,
): Promise<MediaProvider> {
  const now = new Date().toISOString();
  const normalized = normalizeProviderMode(input.mode, input.passthroughPaths, input.presetId);
  const specs =
    normalized.mode === "preset"
      ? MEDIA_TEMPLATES[normalized.presetId].specs
      : normalized.mode === "custom"
        ? parseSpecs(input.specs ?? [])
        : [];
  const provider: MediaProvider = {
    id: generateId(),
    name: input.name,
    baseUrl: input.baseUrl,
    encryptedApiKey: encryptSecret(input.apiKey),
    enabled: input.enabled ?? true,
    priority: input.priority ?? 1,
    mode: normalized.mode,
    presetId: normalized.presetId,
    passthroughPaths: normalized.passthroughPaths,
    models: input.models ?? {},
    specs,
    createdAt: now,
    updatedAt: now,
  };

  run(
    `INSERT INTO media_providers
       (id, name, base_url, encrypted_api_key, enabled, priority, mode, preset_id, passthrough_paths, models, specs, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      provider.id,
      provider.name,
      provider.baseUrl ?? "",
      provider.encryptedApiKey,
      toDbBool(provider.enabled),
      provider.priority,
      provider.mode,
      provider.presetId,
      JSON.stringify(provider.passthroughPaths),
      JSON.stringify(provider.models),
      JSON.stringify(provider.specs),
      provider.createdAt,
      provider.updatedAt,
    ],
  );
  return provider;
}

export async function updateMediaProvider(
  id: string,
  patch: UpdateMediaProviderInput,
): Promise<MediaProvider | null> {
  return withTransaction(async () => {
    const existing = await getMediaProviderById(id);
    if (!existing) return null;

    const normalized = normalizeProviderMode(
      patch.mode ?? existing.mode,
      patch.passthroughPaths ?? existing.passthroughPaths,
      patch.presetId ?? existing.presetId,
    );
    const specs =
      normalized.mode === "preset"
        ? MEDIA_TEMPLATES[normalized.presetId].specs
        : normalized.mode === "custom"
          ? patch.specs === undefined
            ? existing.specs
            : parseSpecs(patch.specs)
          : [];
    const merged: MediaProvider = {
      ...existing,
      name: patch.name ?? existing.name,
      baseUrl: patch.baseUrl ?? existing.baseUrl,
      encryptedApiKey: patch.apiKey ? encryptSecret(patch.apiKey) : existing.encryptedApiKey,
      enabled: patch.enabled === undefined ? existing.enabled : patch.enabled,
      priority: patch.priority ?? existing.priority,
      mode: normalized.mode,
      presetId: normalized.presetId,
      passthroughPaths: normalized.passthroughPaths,
      models: patch.models ?? existing.models,
      specs,
      updatedAt: new Date().toISOString(),
    };

    run(
      `UPDATE media_providers SET
         name = ?, base_url = ?, encrypted_api_key = ?, enabled = ?,
         priority = ?, mode = ?, preset_id = ?, passthrough_paths = ?,
         models = ?, specs = ?, updated_at = ?
       WHERE id = ?`,
      [
        merged.name,
        merged.baseUrl,
        merged.encryptedApiKey,
        toDbBool(merged.enabled),
        merged.priority,
        merged.mode,
        merged.presetId,
        JSON.stringify(merged.passthroughPaths),
        JSON.stringify(merged.models),
        JSON.stringify(merged.specs),
        merged.updatedAt,
        id,
      ],
    );

    pruneUnknownModels(getDb());
    return merged;
  });
}

export async function getMediaProviderById(id: string): Promise<MediaProvider | null> {
  if (!id) return null;
  // A missing row is null on its own; the Redis version had to infer "absent"
  // from an empty HGETALL result and then guess the field defaults.
  return getOne("SELECT * FROM media_providers WHERE id = ?", [id], rowToMediaProvider);
}

export async function listMediaProviders(
  opts: { enabledOnly?: boolean } = {},
): Promise<MediaProvider[]> {
  // `enabledOnly` is a WHERE clause rather than a filter over already-fetched
  // rows, and priority ordering now applies to both branches. The Redis
  // version returned the enabled-only list in whatever order the id set
  // happened to enumerate, which left callers to re-sort defensively.
  return opts.enabledOnly
    ? getAll(
        "SELECT * FROM media_providers WHERE enabled = 1 ORDER BY priority ASC",
        [],
        rowToMediaProvider,
      )
    : getAll("SELECT * FROM media_providers ORDER BY priority ASC", [], rowToMediaProvider);
}

export async function deleteMediaProvider(id: string): Promise<boolean> {
  return withTransaction(async () => {
    // Existence is the affected-row count, so the read-then-delete pair the
    // Redis version needed (HGETALL to distinguish "gone" from "deleted")
    // collapses into the statement itself — and cannot report success for a row
    // it did not delete.
    if (run("DELETE FROM media_providers WHERE id = ?", [id]) === 0) return false;

    // The provider's models stop existing with its row; pruning in the same
    // transaction keeps grants from pointing at a catalogue that no longer has
    // them.
    pruneUnknownModels(getDb());

    return true;
  });
}

/**
 * Resolve a client-facing media model name to a provider + its model row.
 * Providers are consulted in priority order (ascending, then name), matching
 * how the chat proxy picks a provider for a model.
 *
 * The name comparison is the locale-independent one: provider names are
 * Chinese half the time, and `localeCompare` sorts them by pinyin on one
 * machine and by code point on another — so which provider answers a model
 * that two of them both serve would depend on where the process was running.
 */
export async function resolveMediaProviderForModel(
  clientModel: string,
): Promise<{ provider: MediaProvider; upstreamId: string; pricePerItem: number } | null> {
  const providers = await listMediaProviders({ enabledOnly: true });
  const ordered = providers.sort(
    (a, b) => a.priority - b.priority || compareText(a.name, b.name),
  );
  const candidates = ordered.filter((provider) => {
    const model = provider.models[clientModel];
    return Boolean(model?.enabled);
  });
  /**
   * A spec call can only be served by a provider that translates. When both kinds
   * list the same model, the spec provider wins: `/v1/images/*` promises the
   * OpenAI shape, and a passthrough provider would answer with the vendor's.
   * If only a passthrough provider has the model, it is returned anyway so the
   * caller can say "use /v1/raw" rather than "model not found".
   */
  const chosen = candidates.find((provider) => !isPassthroughMode(provider.mode)) ?? candidates[0];
  if (!chosen) return null;
  const model = chosen.models[clientModel];
  return model
    ? { provider: chosen, upstreamId: model.upstreamId, pricePerItem: model.pricePerItem }
    : null;
}

export function pickSpec(
  provider: MediaProvider,
  capability: string,
): MediaSpec | null {
  return provider.specs.find((spec) => spec.capability === capability) ?? null;
}

/**
 * Spec that serves a specific client model.
 *
 * A provider may hold several specs of the same capability when the vendor
 * ships more than one API version (MiniMax video V1 vs V2). Those specs declare
 * `models`, and the model decides which one runs — without it, capability alone
 * would silently send a v2 model to the v1 endpoint.
 */
export function pickSpecForModel(
  provider: MediaProvider,
  capability: string,
  clientModel: string,
): MediaSpec | null {
  const candidates = provider.specs.filter((spec) => spec.capability === capability);
  if (candidates.length === 0) return null;
  const scoped = candidates.find((spec) => spec.models?.includes(clientModel));
  if (scoped) return scoped;
  // A spec that does not declare `models` serves every model of its capability.
  return candidates.find((spec) => !spec.models || spec.models.length === 0) ?? null;
}

/**
 * Spec that serves a request, allowing an image-to-image model to be reached
 * through a provider whose single `image.generate` spec also declares
 * `modes: ["image-to-image"]` (the MiniMax shape) instead of a second spec.
 */
export function pickSpecForRequest(
  provider: MediaProvider,
  capability: MediaCapability,
  clientModel: string,
): MediaSpec | null {
  const exact = pickSpecForModel(provider, capability, clientModel);
  if (exact) return exact;
  if (capability !== "image.edit") return null;
  return (
    provider.specs.find((spec) => {
      const modes = spec.metadata?.modes;
      return Array.isArray(modes) && modes.includes("image-to-image");
    }) ?? null
  );
}
