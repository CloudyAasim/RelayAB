/**
 * src/lib/assistant/models-dev.ts
 *
 * Reads the public models.dev catalogue for the assistant.
 *
 * Why a server-side lookup tool instead of "fetch https://models.dev with
 * fetch_page": the catalogue is one 8 MB JSON document (≈700 KB gzipped) while
 * a single fetched page is capped at 200 KB, and the site itself is a
 * client-rendered shell. Handing the model a URL it cannot actually read is how
 * it fell back to asking the administrator for prices that are published in
 * plain sight.
 *
 * The catalogue is cached in memory because it is large and changes on the
 * order of days, not seconds. The tool result carries the fetch time so a
 * stale answer is visibly stale rather than silently wrong.
 */

/** Provider entry as models.dev publishes it. */
export interface ModelsDevProvider {
  id: string;
  name: string;
  api?: string;
  doc?: string;
  env?: string[];
  models: Record<string, ModelsDevModel>;
}

export interface ModelsDevModel {
  id: string;
  name?: string;
  description?: string;
  family?: string;
  reasoning?: boolean;
  reasoning_options?: Array<{ type?: string; values?: string[] }>;
  tool_call?: boolean;
  structured_output?: boolean;
  temperature?: boolean;
  attachment?: boolean;
  modalities?: { input?: string[]; output?: string[] };
  open_weights?: boolean;
  release_date?: string;
  last_updated?: string;
  limit?: { context?: number; output?: number };
  cost?: {
    input?: number;
    output?: number;
    cache_read?: number;
    cache_write?: number;
  };
  canonical_model_id?: string;
  [key: string]: unknown;
}

export interface ModelsDevCatalog {
  providers: Record<string, ModelsDevProvider>;
}

export interface ModelsDevMatch {
  provider: { id: string; name: string; api?: string; doc?: string };
  model: {
    id: string;
    name: string;
    canonicalId?: string;
    contextWindow: number | null;
    maxOutput: number | null;
    /** USD per 1M tokens, as models.dev publishes it. */
    costUsdPerMillionTokens: {
      input: number | null;
      output: number | null;
      cacheRead: number | null;
      cacheWrite: number | null;
    };
    reasoning: {
      supported: boolean | null;
      levels: string[];
      toggle: boolean | null;
    };
    toolCall: boolean | null;
    structuredOutput: boolean | null;
    temperature: boolean | null;
    modalities: { input: string[]; output: string[] };
    openWeights: boolean | null;
    releaseDate: string | null;
  };
}

const CATALOG_URL = "https://models.dev/catalog.json";
/** models.dev's older/simpler endpoint, same provider-map shape without the wrapper. */
const API_URL = "https://models.dev/api.json";

const CATALOG_TIMEOUT_MS = 25_000;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface CacheEntry {
  catalog: ModelsDevCatalog;
  fetchedAt: number;
}

let cache: CacheEntry | null = null;
let inFlight: Promise<CacheEntry> | null = null;

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function boolOrNull(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/**
 * Accept both shapes models.dev serves: `{ providers: {...} }` from
 * catalog.json and the flat provider map from api.json. Anything else is
 * refused rather than silently treated as an empty catalogue.
 */
export function parseModelsDevCatalog(raw: unknown): ModelsDevCatalog | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const source = (
    obj.providers && typeof obj.providers === "object" && !Array.isArray(obj.providers)
      ? obj.providers
      : obj
  ) as Record<string, unknown>;

  const providers: Record<string, ModelsDevProvider> = {};
  for (const [id, value] of Object.entries(source)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const p = value as Record<string, unknown>;
    if (!p.models || typeof p.models !== "object" || Array.isArray(p.models)) continue;
    providers[id] = {
      id: typeof p.id === "string" ? p.id : id,
      name: typeof p.name === "string" ? p.name : id,
      ...(typeof p.api === "string" ? { api: p.api } : {}),
      ...(typeof p.doc === "string" ? { doc: p.doc } : {}),
      ...(Array.isArray(p.env) ? { env: strings(p.env) } : {}),
      models: p.models as Record<string, ModelsDevModel>,
    };
  }
  return Object.keys(providers).length > 0 ? { providers } : null;
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_]+/g, "-");
}

function compact(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function modelScore(modelId: string, name: string, canonicalId: string | undefined, query: string): number {
  const q = normalize(query);
  const qc = compact(query);
  const id = normalize(modelId);
  const idNoProvider = id.includes("/") ? id.slice(id.lastIndexOf("/") + 1) : id;
  const n = normalize(name);
  const c = canonicalId ? normalize(canonicalId) : "";

  if (id === q || idNoProvider === q) return 100;
  if (compact(modelId) === qc || compact(idNoProvider) === qc) return 98;
  if (n === q) return 95;
  if (c === q || (c && c.slice(c.lastIndexOf("/") + 1) === q)) return 92;
  if (idNoProvider.includes(q) || id.includes(q) || n.includes(q)) return 70;
  if (qc && (compact(idNoProvider).includes(qc) || compact(n).includes(qc))) return 68;

  const tokens = q.split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.length > 0) {
    const haystack = `${id} ${n} ${c}`;
    if (tokens.every((token) => haystack.includes(token))) return 45;
  }
  return 0;
}

/**
 * Pure search over the catalogue. Exported so the matching rules can be tested
 * without touching the network.
 */
export function searchModelsDev(
  catalog: ModelsDevCatalog,
  query: string,
  opts: { provider?: string; limit?: number } = {},
): ModelsDevMatch[] {
  const providerFilter = opts.provider?.trim().toLowerCase() ?? "";
  const providerCompact = compact(providerFilter);
  const limit = Math.max(1, Math.min(opts.limit ?? 8, 20));
  const scored: Array<{ score: number; match: ModelsDevMatch }> = [];

  for (const provider of Object.values(catalog.providers)) {
    if (providerFilter) {
      const matchesProvider =
        provider.id.toLowerCase().includes(providerFilter) ||
        provider.name.toLowerCase().includes(providerFilter) ||
        (providerCompact && compact(provider.id).includes(providerCompact)) ||
        (providerCompact && compact(provider.name).includes(providerCompact));
      if (!matchesProvider) continue;
    }

    for (const [modelId, raw] of Object.entries(provider.models)) {
      if (!raw || typeof raw !== "object") continue;
      const id = typeof raw.id === "string" ? raw.id : modelId;
      const name = typeof raw.name === "string" ? raw.name : id;
      const canonical = typeof raw.canonical_model_id === "string" ? raw.canonical_model_id : undefined;
      const score = modelScore(id, name, canonical, query);
      if (score === 0) continue;

      const options = Array.isArray(raw.reasoning_options) ? raw.reasoning_options : [];
      const levels = options.flatMap((option) =>
        option && option.type === "effort" ? strings(option.values) : [],
      );
      const toggle = options.some((option) => option && option.type === "toggle")
        ? true
        : null;
      const cost = raw.cost && typeof raw.cost === "object" ? raw.cost : {};

      scored.push({
        score,
        match: {
          provider: {
            id: provider.id,
            name: provider.name,
            ...(provider.api ? { api: provider.api } : {}),
            ...(provider.doc ? { doc: provider.doc } : {}),
          },
          model: {
            id,
            name,
            ...(canonical ? { canonicalId: canonical } : {}),
            contextWindow: numberOrNull(raw.limit?.context),
            maxOutput: numberOrNull(raw.limit?.output),
            costUsdPerMillionTokens: {
              input: numberOrNull(cost.input),
              output: numberOrNull(cost.output),
              cacheRead: numberOrNull(cost.cache_read),
              cacheWrite: numberOrNull(cost.cache_write),
            },
            reasoning: {
              supported: boolOrNull(raw.reasoning),
              levels,
              toggle,
            },
            toolCall: boolOrNull(raw.tool_call),
            structuredOutput: boolOrNull(raw.structured_output),
            temperature: boolOrNull(raw.temperature),
            modalities: {
              input: strings(raw.modalities?.input),
              output: strings(raw.modalities?.output),
            },
            openWeights: boolOrNull(raw.open_weights),
            releaseDate: typeof raw.release_date === "string" ? raw.release_date : null,
          },
        },
      });
    }
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.match.provider.id.localeCompare(b.match.provider.id) ||
      a.match.model.id.localeCompare(b.match.model.id),
  );
  return scored.slice(0, limit).map((entry) => entry.match);
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "RelayAB assistant" },
    signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.json();
}

/**
 * Fetch (or reuse) the catalogue. A stale cache beats a failed refresh; only a
 * cold cache with no working endpoint throws.
 */
export async function loadModelsDevCatalog(): Promise<{
  catalog: ModelsDevCatalog;
  fetchedAt: string;
  stale: boolean;
}> {
  const now = Date.now();
  if (cache && now - cache.fetchedAt < CACHE_TTL_MS) {
    return {
      catalog: cache.catalog,
      fetchedAt: new Date(cache.fetchedAt).toISOString(),
      stale: false,
    };
  }
  if (!inFlight) {
    inFlight = (async () => {
      let lastError: unknown = null;
      for (const url of [CATALOG_URL, API_URL]) {
        try {
          const parsed = parseModelsDevCatalog(await fetchJson(url));
          if (!parsed) throw new Error(`unexpected shape from ${url}`);
          return { catalog: parsed, fetchedAt: Date.now() };
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError instanceof Error ? lastError : new Error(String(lastError));
    })().finally(() => {
      inFlight = null;
    });
  }
  try {
    const fresh = await inFlight;
    cache = fresh;
    return {
      catalog: fresh.catalog,
      fetchedAt: new Date(fresh.fetchedAt).toISOString(),
      stale: false,
    };
  } catch (err) {
    if (cache) {
      return {
        catalog: cache.catalog,
        fetchedAt: new Date(cache.fetchedAt).toISOString(),
        stale: true,
      };
    }
    throw err;
  }
}

/** Test-only: clear the module cache between cases. */
export function __resetModelsDevCacheForTest(): void {
  cache = null;
  inFlight = null;
}
