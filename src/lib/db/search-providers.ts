/**
 * src/lib/db/search-providers.ts
 *
 * Repository for **web-search backends** — the search analogue of
 * `media-providers`, and deliberately the same shape: one row is one vendor
 * endpoint plus its credential, with `enabled` and `priority` deciding which
 * one serves a request.
 *
 * Why a table instead of more environment variables: changing a search vendor
 * used to require editing Dokku config and redeploying. It is the same class of
 * decision as adding a chat or media provider, so it belongs in the same place,
 * with the same add/edit/disable/priority/test controls.
 *
 * The environment is not removed. A deployment with **zero rows** keeps using
 * `TAVILY_API_KEY` / `BRAVE_SEARCH_API_KEY` / `SEARXNG_URL`, so upgrading does
 * not turn search off. Once a row exists the table is authoritative — a
 * disabled row is skipped, and disabling every row means search is unconfigured
 * rather than silently falling back to whatever the environment still holds.
 *
 * ## The `spec` column
 *
 * A row carries a **search spec** — the declarative description of how to
 * talk to that vendor (`src/lib/search/spec.ts`). The admin panel seeds it
 * from a built-in template or lets the operator write one directly; every row
 * saved by this repository stores it. A row whose stored spec is missing or
 * corrupt cannot answer and is skipped.
 */
import { encryptSecret } from "../crypto/secrets";
import { generateId } from "../crypto/hashing";
import { getAll, getOne, run, toDbBool, fromDbBool } from "./sqlite";
import { parseSearchSpec, type SearchSpec } from "../search/spec";
import { searchTemplateByKind, specForLegacyRow } from "../search/templates";
import {
  SERVICE_ID_PATTERN as SERVICE_ID_RULES,
  slugifyServiceId,
  uniqueServiceId as uniqueServiceIdAmong,
} from "../search/service-id";

/**
 * The vendors that ship with a built-in template.
 *
 * Not a closed set: a row that carries its own spec may name any vendor. The
 * list is what the panel offers as a starting point, and what a row without a
 * spec is matched against.
 */
export const SEARCH_PROVIDER_KINDS = ["tavily", "brave", "searxng"] as const;
export type SearchProviderKind = (typeof SEARCH_PROVIDER_KINDS)[number];

export function isSearchProviderKind(value: unknown): value is SearchProviderKind {
  return typeof value === "string" && (SEARCH_PROVIDER_KINDS as readonly string[]).includes(value);
}

export interface SearchProviderRecord {
  id: string;
  name: string;
  /**
   * The name a **client** uses to ask for this service.
   *
   * The same idea as a chat model's client-visible name: the deployment
   * publishes a catalogue, the caller names one of the entries, and the gateway
   * routes to it.
   */
  serviceId: string;
  /** Vendor label used in the panel and in usage rows. */
  kind: string;
  baseUrl: string;
  encryptedApiKey: string;
  enabled: boolean;
  priority: number;
  /** Whole credits charged per call through this backend. */
  creditsPerCall: number;
  /** The row's own spec. Null when the row has none; such a row cannot answer. */
  spec: SearchSpec | null;
  createdAt: string;
  updatedAt: string;
}

export type PublicSearchProvider = Omit<SearchProviderRecord, "encryptedApiKey"> & {
  /** Whether a key is stored, without exposing it. */
  hasApiKey: boolean;
};

export interface CreateSearchProviderInput {
  name: string;
  kind: string;
  baseUrl?: string;
  apiKey?: string;
  enabled?: boolean;
  priority?: number;
  creditsPerCall?: number;
  /** The row's own spec. Omitted on create = use the built-in template named by `kind`. */
  spec?: unknown;
  /**
   * The name clients use to ask for this service. Derived from the display
   * name when it is not given, so a row is always nameable.
   */
  serviceId?: string;
}

export interface UpdateSearchProviderInput {
  name?: string;
  kind?: string;
  baseUrl?: string;
  apiKey?: string;
  enabled?: boolean;
  priority?: number;
  creditsPerCall?: number;
  /** The row's own spec. Required on every readable row; `null` is refused. */
  spec?: unknown;
  /** The name clients use to ask for this service. */
  serviceId?: string;
}

/** A sanity ceiling, not an economic statement. */
export const MAX_CREDITS_PER_CALL = 1_000_000;

export class SearchProviderValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid search provider: ${issues.join("; ")}`);
    this.name = "SearchProviderValidationError";
  }
}

function rowToSearchProvider(row: Record<string, unknown>): SearchProviderRecord {
  const kind = isSearchProviderKind(row.kind) ? row.kind : String(row.kind ?? "searxng");
  return {
    id: String(row.id),
    name: String(row.name),
    serviceId: String(row.service_id ?? ""),
    kind,
    baseUrl: String(row.base_url ?? ""),
    encryptedApiKey: String(row.encrypted_api_key ?? ""),
    enabled: fromDbBool(row.enabled),
    priority: Number(row.priority ?? 1),
    creditsPerCall: Number(row.credits_per_call ?? 1),
    spec: parseStoredSpec(row.spec),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

/**
 * What a client-visible service name may look like.
 *
 * The rules of a model name, because it is the same job: it goes in a JSON
 * body, in a URL, and in a client's configuration, so it has to survive being
 * copied around. Letters, digits, dot, dash and underscore; nothing else.
 */
const SERVICE_ID_PATTERN = SERVICE_ID_RULES;

/**
 * A service name that is not taken yet.
 *
 * The suffix is a number rather than a random string, so an operator reading
 * the list can tell "tavily-2" from "tavily-2k3j9" — the second one is a
 * collision and the first one is a second instance of the same vendor.
 */
async function uniqueServiceId(base: string): Promise<string> {
  const taken = (await listSearchProviders()).map((row) => row.serviceId);
  return uniqueServiceIdAmong(base, taken);
}

/**
 * Read the stored spec back.
 *
 * A corrupt column must not take down the read; the row then reads as "no
 * spec" and is reported unusable until the operator saves a valid one.
 */
function parseStoredSpec(raw: unknown): SearchSpec | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "object") {
    const parsed = parseSearchSpec(raw);
    return parsed.ok ? parsed.spec : null;
  }
  if (typeof raw !== "string") return null;
  try {
    const parsed = parseSearchSpec(JSON.parse(raw));
    return parsed.ok ? parsed.spec : null;
  } catch {
    return null;
  }
}

/** Never hand the ciphertext out. */
export function toPublicSearchProvider(provider: SearchProviderRecord): PublicSearchProvider {
  const { encryptedApiKey, ...rest } = provider;
  return { ...rest, hasApiKey: encryptedApiKey.length > 0 };
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * The rules that make a row usable.
 *
 * A row is checked by the **protocol's own validator**, not by a second set of
 * rules here. That is the whole point of `parseSearchSpec`: a rule that exists
 * in one place and not the other is a rule that is checked in the panel and not
 * in the assistant, and that has already happened once in this codebase
 * (`statusMap`).
 */
function validate(input: {
  name: string;
  kind: string;
  baseUrl: string;
  apiKey: string;
  creditsPerCall: number;
  spec: unknown;
}): string[] {
  const issues: string[] = [];
  if (!input.name.trim()) issues.push("name is required");
  if (input.name.length > 120) issues.push("name is too long");
  if (!input.kind.trim()) issues.push("kind is required");
  if (input.kind.length > 60) issues.push("kind is too long");

  if (input.baseUrl.trim() && !isHttpUrl(input.baseUrl.trim())) {
    issues.push("base URL must be http(s)");
  }

  if (input.spec === undefined || input.spec === null) {
    const template = searchTemplateByKind(input.kind);
    if (!template) {
      issues.push(
        `kind "${input.kind}" 没有内置模板 — 请给它一份 spec，或者用 ${SEARCH_PROVIDER_KINDS.join(" / ")}`,
      );
    } else {
      issues.push("spec is required");
    }
  } else {
    const parsed = parseSearchSpec(input.spec);
    if (!parsed.ok) {
      issues.push(...parsed.errors);
    } else {
      const spec = parsed.spec;
      // The spec's own address, unless the row has one.
      const address = input.baseUrl.trim() || spec.baseUrl?.trim() || "";
      if (!address) {
        issues.push(`${spec.displayName ?? spec.vendor ?? "该服务商"} requires a base URL`);
      }
      const auth = spec.auth;
      if (auth && auth.type !== "none" && auth.required !== false && !input.apiKey.trim()) {
        issues.push(`${spec.displayName ?? spec.vendor ?? "该服务商"} requires an API key`);
      }
    }
  }

  // Zero is a deliberate "free", so the range starts there; a negative price
  // would credit the caller on every search.
  if (!Number.isInteger(input.creditsPerCall) || input.creditsPerCall < 0) {
    issues.push("credits per call must be a non-negative integer");
  } else if (input.creditsPerCall > MAX_CREDITS_PER_CALL) {
    issues.push(`credits per call must be at most ${MAX_CREDITS_PER_CALL}`);
  }
  return issues;
}

export async function createSearchProvider(
  input: CreateSearchProviderInput,
): Promise<SearchProviderRecord> {
  const key = input.apiKey?.trim() ?? "";
  const baseUrl = input.baseUrl?.trim() ?? "";
  const creditsPerCall = input.creditsPerCall ?? 1;
  // A built-in kind is shorthand for its template; the row still stores the
  // resolved spec so every readable row has one authoritative document.
  const specInput =
    input.spec === undefined || input.spec === null
      ? searchTemplateByKind(input.kind)?.spec
      : input.spec;
  const issues = validate({
    name: input.name,
    kind: input.kind,
    baseUrl,
    apiKey: key,
    creditsPerCall,
    spec: specInput,
  });
  if (issues.length) throw new SearchProviderValidationError(issues);

  const serviceId = await resolveServiceId(input.serviceId, input.name, input.kind);
  const parsedSpec = parseStoredSpec(specInput);
  if (!parsedSpec) throw new SearchProviderValidationError(["spec is required"]);
  const now = new Date().toISOString();
  const record: SearchProviderRecord = {
    id: generateId(),
    name: input.name.trim(),
    serviceId,
    kind: input.kind.trim(),
    baseUrl,
    encryptedApiKey: key ? encryptSecret(key) : "",
    enabled: input.enabled ?? true,
    priority: Number.isInteger(input.priority) ? Math.trunc(input.priority!) : 1,
    creditsPerCall: Math.trunc(creditsPerCall),
    spec: parsedSpec,
    createdAt: now,
    updatedAt: now,
  };

  run(
    `INSERT INTO search_providers
       (id, name, kind, base_url, encrypted_api_key, enabled, priority,
        credits_per_call, spec, service_id, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      record.id,
      record.name,
      record.kind,
      record.baseUrl,
      record.encryptedApiKey,
      toDbBool(record.enabled),
      record.priority,
      record.creditsPerCall,
      record.spec ? JSON.stringify(record.spec) : "",
      record.serviceId,
      record.createdAt,
      record.updatedAt,
    ],
  );

  /**
   * The default is **not** a thing.
   *
   * There is no "the service that serves when nobody names one": a deployment
   * can offer several, and the one that answers is the one the caller chose —
   * the client by name, the person by their own settings. A hidden default
   * would be exactly the invisible choice this is meant to remove, and it
   * would also be the one nobody could see.
   */
  return record;
}

/**
 * The service name a row will carry.
 *
 * The operator's name when they gave one, a slug of the display name when they
 * did not, and always unique — two rows cannot answer to the same name, or a
 * client asking for one of them would get the other.
 */
async function resolveServiceId(
  requested: string | undefined,
  name: string,
  kind: string,
): Promise<string> {
  const trimmed = requested?.trim() ?? "";
  if (!trimmed) return uniqueServiceId(slugifyServiceId(name, kind));
  if (!SERVICE_ID_PATTERN.test(trimmed)) {
    throw new SearchProviderValidationError([
      "service id 只能包含字母、数字、点、下划线和短横线，且必须以字母或数字开头",
    ]);
  }
  const taken = (await listSearchProviders()).some((row) => row.serviceId === trimmed);
  if (taken) {
    throw new SearchProviderValidationError([`service id "${trimmed}" 已经被别的搜索服务用了`]);
  }
  return trimmed;
}

/** The row a client names, by its client-visible name. */
export async function findSearchProviderByServiceId(
  serviceId: string,
): Promise<SearchProviderRecord | null> {
  const trimmed = serviceId.trim();
  if (!trimmed) return null;
  return getOne("SELECT * FROM search_providers WHERE service_id = ?", [trimmed], rowToSearchProvider);
}

export async function getSearchProviderById(id: string): Promise<SearchProviderRecord | null> {
  return getOne("SELECT * FROM search_providers WHERE id = ?", [id], rowToSearchProvider);
}

/**
 * Priority first, then name — the same order the runtime resolver falls back
 * through.
 *
 * The marked default is **not** moved to the front of the list: the list is the
 * order the services are considered in, and the one that answers is marked
 * with a badge rather than by its position. Moving it would make the order
 * and the badge two different answers to "which one is it".
 *
 * The name is compared the way SQLite compares it (byte order), the same as
 * the chat providers' table does — the two used to disagree, and the media
 * providers' list is the odd one out. `priority` decides what actually serves
 * either way.
 */
export async function listSearchProviders(
  opts: { enabledOnly?: boolean } = {},
): Promise<SearchProviderRecord[]> {
  const where = opts.enabledOnly ? "WHERE enabled = 1" : "";
  return getAll(
    `SELECT * FROM search_providers ${where} ORDER BY priority ASC, name ASC, id ASC`,
    [],
    rowToSearchProvider,
  );
}

export async function updateSearchProvider(
  id: string,
  patch: UpdateSearchProviderInput,
): Promise<SearchProviderRecord | null> {
  const existing = await getSearchProviderById(id);
  if (!existing) return null;

  const kind = patch.kind ?? existing.kind;
  const baseUrl = patch.baseUrl === undefined ? existing.baseUrl : patch.baseUrl.trim();
  const newKey = patch.apiKey?.trim() ?? "";
  // A blank key on edit means "keep the stored one", exactly like media
  // providers: the form never has to hold the secret again.
  const encryptedApiKey = newKey ? encryptSecret(newKey) : existing.encryptedApiKey;
  const name = patch.name === undefined ? existing.name : patch.name.trim();
  const creditsPerCall =
    patch.creditsPerCall === undefined ? existing.creditsPerCall : Math.trunc(patch.creditsPerCall);
  let specInput: unknown =
    patch.spec === undefined ? existing.spec : patch.spec;
  // Changing the vendor without supplying a spec replaces the stored spec with
  // the new vendor's built-in template when one exists. A row saved before the
  // protocol existed has no spec; the first edit (even a toggle) stores its
  // built-in template instead of rejecting every write forever.
  if (patch.spec === undefined) {
    const kindChanged = patch.kind !== undefined && patch.kind !== existing.kind;
    if (specInput === null || specInput === undefined) {
      specInput = kindChanged
        ? searchTemplateByKind(kind)?.spec ?? null
        : specForLegacyRow(kind, baseUrl);
    } else if (kindChanged) {
      specInput = searchTemplateByKind(kind)?.spec ?? null;
    }
  }
  if (specInput === null || specInput === undefined) {
    throw new SearchProviderValidationError(["spec is required"]);
  }
  const spec = parseStoredSpec(specInput);
  if (!spec) throw new SearchProviderValidationError(["spec is required"]);

  // Validation needs to know whether a usable key exists after the merge, not
  // just whether this patch carried one.
  const keyPresent = Boolean(newKey || existing.encryptedApiKey);
  const issues = validate({
    name,
    kind,
    baseUrl,
    apiKey: keyPresent ? "present" : "",
    creditsPerCall,
    spec: specInput,
  });
  if (issues.length) throw new SearchProviderValidationError(issues);

  const merged: SearchProviderRecord = {
    ...existing,
    name,
    kind,
    baseUrl,
    encryptedApiKey: newKey ? encryptedApiKey : existing.encryptedApiKey,
    enabled: patch.enabled === undefined ? existing.enabled : patch.enabled,
    priority:
      patch.priority === undefined ? existing.priority : Math.trunc(patch.priority),
    creditsPerCall,
    spec,
    updatedAt: new Date().toISOString(),
  };

  /**
   * The client-visible name.
   *
   * Explicitly blank means "derive it from the current name/kind again"; a
   * service always needs a name clients can ask for, so this resets it rather
   * than storing an empty one (which no client could select).
   */
  if (patch.serviceId !== undefined) {
    const wanted = patch.serviceId.trim();
    if (wanted) {
      if (!SERVICE_ID_PATTERN.test(wanted)) {
        throw new SearchProviderValidationError([
          "service id 只能包含字母、数字、点、下划线和短横线，且必须以字母或数字开头",
        ]);
      }
      const clash = (await listSearchProviders()).some(
        (row) => row.serviceId === wanted && row.id !== id,
      );
      if (clash) {
        throw new SearchProviderValidationError([`service id "${wanted}" 已经被别的搜索服务用了`]);
      }
      merged.serviceId = wanted;
    } else {
      const taken = (await listSearchProviders())
        .filter((row) => row.id !== id)
        .map((row) => row.serviceId);
      merged.serviceId = uniqueServiceIdAmong(slugifyServiceId(name, kind), taken);
    }
  }

  run(
    `UPDATE search_providers
        SET name = ?, kind = ?, base_url = ?, encrypted_api_key = ?,
            enabled = ?, priority = ?, credits_per_call = ?, spec = ?,
            service_id = ?, updated_at = ?
      WHERE id = ?`,
    [
      merged.name,
      merged.kind,
      merged.baseUrl,
      merged.encryptedApiKey,
      toDbBool(merged.enabled),
      merged.priority,
      merged.creditsPerCall,
      merged.spec ? JSON.stringify(merged.spec) : "",
      merged.serviceId,
      merged.updatedAt,
      id,
    ],
  );

  return getSearchProviderById(id);
}

export async function deleteSearchProvider(id: string): Promise<boolean> {
  return run("DELETE FROM search_providers WHERE id = ?", [id]) > 0;
}
