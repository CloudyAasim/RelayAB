/**
 * src/lib/db/sqlite.ts
 *
 * SQLite connection management, schema and row↔entity mapping.
 *
 * Replaces the previous Redis-backed store. The database is a single file
 * managed by Node's built-in `node:sqlite` (Node >= 22.5) -no service to
 * install, no port to bind, no password to configure, and no container
 * networking to get wrong. Backup is "copy the file".
 *
 * Design notes:
 * - Entities are defined once as Zod schemas in `types.ts`. Tables mirror
 *   those fields one-to-one, and every read runs the row back through the
 *   same schema. That replaces the hand-written `hashTo*` deserialisers the
 *   Redis version needed (Upstash auto-parses JSON, so every field had to be
 *   decoded defensively) with a single `parse` call.
 * - Structured values (`allowedModels`, `modelMapping`, `modelConfigs`,
 *   `headers`, `models`, `specs`) are stored as JSON text. SQLite has no map
 *   type, and these are read whole and written whole -never queried into.
 * - Booleans are stored as INTEGER 0/1. `node:sqlite` has no boolean binding,
 *   so `toRow`/`fromRow` normalise explicitly rather than letting a truthy
 *   number leak into the entity.
 * - Timestamps stay ISO strings, matching what the Zod schemas and the whole
 *   app already use. `createdAt`/`updatedAt` remain text so every existing
 *   comparison and sort keeps working unchanged.
 */

import { createRequire } from "node:module";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  ApiKeySchema,
  ProviderSchema,
  UserGroupSchema,
  UserSchema,
  UsageLogSchema,
  type ApiKey,
  type Provider,
  type User,
  type UserGroup,
  type UsageLog,
} from "./types";
import { normalizeMediaProviderMode, type MediaProvider } from "../media/spec";
import { localPlanTypeOf, normalizeHost, type Plan, type PlanPoolEntry, type PlanUpstream } from "../plans/types";
import { slugifyServiceId, uniqueServiceId } from "../search/service-id";
import {
  derivedFaceFlags,
  dialectsOf,
  normalizeProtocolMode,
  parseRoutes,
  passthroughRoutes,
  resolveRoutes,
  routesFor,
  routesOf,
  serializeRoutes,
  type Dialect,
} from "../protocol/surface-routes";

/**
 * `node:sqlite` is a Node builtin (>= 22.5), but the bundlers in this project
 * predate it and try to resolve it from npm: the Vitest run dies with
 * "Failed to load url sqlite" and the Next build chokes on it too.
 *
 * It is therefore declared external in two places — `server.deps.external` in
 * vitest.config.ts and `webpack.externals` in next.config.ts. The import is
 * static rather than a dynamic createRequire so that both bundlers can see it
 * and externalise it explicitly, instead of one of them being bypassed.
 */
export type Database = InstanceType<typeof DatabaseSync>;

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

/**
 * Applied in order on every open; each statement is idempotent
 * (`IF NOT EXISTS`), so this doubles as the migration mechanism. There is no
 * released SQLite schema yet, so `schema_version` is bookkeeping for the first
 * change that will need it rather than a used facility today.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS schema_version (
  version     INTEGER PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS users (
  id             TEXT PRIMARY KEY,
  username       TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  role           TEXT NOT NULL,
  display_name   TEXT NOT NULL,
  timezone       TEXT,
  realtime_model TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  last_login_at  TEXT,
  quota_type     TEXT NOT NULL,
  quota_limit    INTEGER NOT NULL,
  quota_used     INTEGER NOT NULL DEFAULT 0,
  max_active_keys INTEGER NOT NULL,
  allowed_models TEXT NOT NULL DEFAULT 'null'
);

-- Assignment templates for access scope only. Quota and key caps belong to the
-- account, never to a group. A member's own row mirrors these values; the
-- column is not a foreign key because SQLite cannot add one to an existing
-- table, so deleting a group unbinds its members in the repository instead.
CREATE TABLE IF NOT EXISTS user_groups (
  id                       TEXT PRIMARY KEY,
  name                     TEXT NOT NULL UNIQUE,
  description              TEXT,
  allowed_models           TEXT NOT NULL DEFAULT 'null',
  allowed_search_providers TEXT NOT NULL DEFAULT 'null',
  allowed_plans            TEXT NOT NULL DEFAULT '[]',
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_keys (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label          TEXT NOT NULL,
  key_hash       TEXT NOT NULL UNIQUE,
  key_prefix     TEXT NOT NULL,
  expires_at     TEXT,
  force_disabled INTEGER NOT NULL DEFAULT 0,
  enabled        INTEGER NOT NULL,
  allowed_models TEXT NOT NULL DEFAULT '[]',
  created_at     TEXT NOT NULL,
  last_used_at   TEXT
);
CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id);

CREATE TABLE IF NOT EXISTS providers (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  kind               TEXT NOT NULL,
  base_url           TEXT,
  encrypted_api_key  TEXT NOT NULL,
  model_mapping      TEXT NOT NULL DEFAULT '{}',
  model_configs      TEXT NOT NULL DEFAULT '{}',
  enabled            INTEGER NOT NULL,
  priority           INTEGER NOT NULL DEFAULT 0,
  headers            TEXT NOT NULL DEFAULT '{}',
  upstream_format    TEXT NOT NULL DEFAULT 'responses',
  openai_enabled     INTEGER NOT NULL DEFAULT 1,
  anthropic_enabled  INTEGER NOT NULL DEFAULT 0,
  anthropic_base_url TEXT,
  text_specs         TEXT,
  active_mode        TEXT,
  surface_routes     TEXT,
  protocol_mode      TEXT,
  upstream_dialects  TEXT,
  realtime_url       TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media_providers (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  base_url          TEXT NOT NULL,
  encrypted_api_key TEXT NOT NULL,
  enabled           INTEGER NOT NULL,
  priority          INTEGER NOT NULL DEFAULT 0,
  -- 'spec' | 'passthrough' (legacy 'advanced' | 'simple' | 'restricted' still readable)
  mode              TEXT NOT NULL DEFAULT 'custom',
  preset_id         TEXT NOT NULL DEFAULT '',
  passthrough_paths TEXT NOT NULL DEFAULT '[]',
  models            TEXT NOT NULL DEFAULT '{}',
  specs             TEXT NOT NULL DEFAULT '[]',
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

-- Web-search backends, managed like every other provider.
--
-- kind is the wire protocol ('tavily' | 'brave' | 'searxng'); base_url is
-- the endpoint for SearXNG and an optional override for the keyed APIs.
-- encrypted_api_key is empty for a keyless SearXNG row rather than NULL,
-- because the column is NOT NULL and the repository already treats "" as
-- "no key" everywhere.
--
-- When this table has no rows the resolver falls back to the environment
-- variables (TAVILY_API_KEY / BRAVE_SEARCH_API_KEY / SEARXNG_URL), so an
-- upgrade does not silently turn search off. Once a row exists it is the
-- authority: disabling every row is a real "off", not "fall back".
CREATE TABLE IF NOT EXISTS search_providers (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  kind              TEXT NOT NULL,
  base_url          TEXT NOT NULL DEFAULT '',
  encrypted_api_key TEXT NOT NULL DEFAULT '',
  enabled           INTEGER NOT NULL DEFAULT 1,
  priority          INTEGER NOT NULL DEFAULT 1,
  -- What one call through this provider costs, in whole credits. Kept on the
  -- row rather than in one global setting because two backends can have very
  -- different economics (a paid API and a self-hosted instance).
  credits_per_call  INTEGER NOT NULL DEFAULT 1,
  -- The row's own search spec: the declarative description of how to talk to
  -- this vendor. Empty means "use the built-in template this row's kind
  -- names", which is what every row written before the protocol existed means.
  -- A row that carries one can describe a vendor this build has never heard of.
  spec              TEXT NOT NULL DEFAULT '',
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_search_providers_enabled
  ON search_providers(enabled, priority);

-- Subscription plans (MiniMax MPlan, and anything shaped like it) and local
-- plans.
--
-- A passthrough plan is deliberately not a model provider: nothing here is
-- routed by model name, and no price is attached to a call. It is a
-- credentialed upstream account whose quota belongs to the vendor, and every
-- request under /v1/... carrying that plan's key is forwarded verbatim to
-- base_url. RelayAB swaps the credential in and streams the answer back, so the
-- vendor's own quota endpoints (and its own errors) are what the client sees —
-- a second accounting layer here would only disagree with the one being paid
-- for. Those rows leave local_model empty and pool at '[]'.
--
-- A kind = 'local' plan is the other way round: it holds no vendor credential
-- (base_url and encrypted_api_key are stored empty) and instead names a model
-- of its own in local_model for clients to call, spreading those calls over
-- the (provider, model) pairs in pool. Those calls go through this
-- deployment's providers; like every plan key they never draw on the relay
-- pool — tokens are recorded on the plan's ledger (plan:<id>, credits 0) and
-- the operator pays the providers' bills — which is why a local row carries
-- no price of its own.
--
-- probe_path is the endpoint the admin panel reads to show the remaining
-- quota. It is a column rather than a constant because the next vendor with a
-- plan will not spell it /v1/token_plan/remains. Local plans have no upstream
-- to ask, so the panel skips the probe for them.
CREATE TABLE IF NOT EXISTS plans (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  kind              TEXT NOT NULL DEFAULT 'minimax',
  base_url          TEXT NOT NULL,
  encrypted_api_key TEXT NOT NULL,
  enabled           INTEGER NOT NULL DEFAULT 1,
  priority          INTEGER NOT NULL DEFAULT 1,
  probe_path        TEXT NOT NULL DEFAULT '/v1/token_plan/remains',
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plans_enabled ON plans(enabled, priority);

CREATE TABLE IF NOT EXISTS usage_logs (
  id                TEXT PRIMARY KEY,
  api_key_id        TEXT NOT NULL,
  user_id           TEXT NOT NULL,
  provider_id       TEXT NOT NULL,
  model             TEXT NOT NULL,
  upstream_model    TEXT NOT NULL,
  prompt_tokens     INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens      INTEGER NOT NULL DEFAULT 0,
  credits_used      INTEGER NOT NULL DEFAULT 0,
  images            INTEGER,
  capability        TEXT,
  status            TEXT NOT NULL,
  error_message     TEXT,
  billing_mode      TEXT,
  cached_prompt_tokens INTEGER,
  cache_write_tokens   INTEGER,
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_logs_key     ON usage_logs(api_key_id, created_at);
CREATE INDEX IF NOT EXISTS idx_usage_logs_user    ON usage_logs(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_usage_logs_created ON usage_logs(created_at);

-- Hourly pre-aggregation, which is what range figures are read from now.
--
-- usage_logs is capped at MAX_LOGS_PER_KEY rows per key, so a range report
-- scanning it undercounts exactly when a key is busy — and "busy" and "you are
-- looking at last month" are the same condition. Every figure here is instead
-- accumulated as traffic happens, so a range costs the same whether the key made
-- ten requests in it or ten million.
--
-- The bucket is a UTC hour, which is the only timezone-independent choice and
-- the one this app can store exactly: its two display zones are UTC+0 and
-- UTC+8, both whole hours, so a local hour is always exactly one of these.
-- (No backticks in this comment: the schema lives in a template literal, and a
-- backtick here would close it. Cost one confusing parse error.)
-- Keyed by everything a breakdown can group by. user_id is carried in the row
-- rather than the key because it is functionally dependent on api_key_id — a key
-- has exactly one owner — so putting it in the key would only widen the index
-- without letting any grouping that does not exist today.
CREATE TABLE IF NOT EXISTS usage_buckets (
  api_key_id        TEXT NOT NULL,
  provider_id       TEXT NOT NULL,
  model             TEXT NOT NULL,
  bucket            TEXT NOT NULL,
  user_id           TEXT NOT NULL,
  prompt_tokens     INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens      INTEGER NOT NULL DEFAULT 0,
  credits_used      INTEGER NOT NULL DEFAULT 0,
  images            INTEGER NOT NULL DEFAULT 0,
  requests          INTEGER NOT NULL DEFAULT 0,
  cached_prompt_tokens         INTEGER NOT NULL DEFAULT 0,
  cache_reported_prompt_tokens INTEGER NOT NULL DEFAULT 0,
  cache_reported_requests      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (api_key_id, provider_id, model, bucket)
);
-- The one direction a range query goes.
CREATE INDEX IF NOT EXISTS idx_usage_buckets_bucket ON usage_buckets(bucket);
-- The other direction, keyed by whose money was spent rather than by key:
-- listApiKeyIdsForUsage has to find every id this person was charged through,
-- including ids whose api_keys row has since been deleted.
CREATE INDEX IF NOT EXISTS idx_usage_buckets_user ON usage_buckets(user_id);

-- Running per-key totals. Kept as a separate table rather than recomputed with
-- a SUM over usage_logs on every request: the proxy path reads it on every
-- single call, and the Redis version relied on HINCRBY for the same reason.
CREATE TABLE IF NOT EXISTS usage_totals (
  api_key_id        TEXT PRIMARY KEY,
  prompt_tokens     INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens      INTEGER NOT NULL DEFAULT 0,
  credits_used      INTEGER NOT NULL DEFAULT 0,
  images            INTEGER NOT NULL DEFAULT 0,
  requests          INTEGER NOT NULL DEFAULT 0
);

-- Small key/value bag (currently just publicUrl). A table rather than a
-- settings blob so adding a setting does not need a schema change.
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Whether the one-time bootstrap has run. The Redis version claimed the slot
-- with SETNX; here an INSERT that violates the primary key is the same trick
-- expressed in SQL, and it is race-free inside a transaction.
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Login failure counters for the throttle in lib/auth/login-throttle.ts.
-- A table of its own rather than a settings row: it is written on every failed
-- login and must never collide with application data. expires_at is epoch
-- seconds so the rolling window is a plain integer comparison.
CREATE TABLE IF NOT EXISTS login_throttle (
  key        TEXT PRIMARY KEY,
  count      INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- The AI assistant runs on the *user's own* upstream key rather than on the
-- admin's providers, so the configuration is per user: one row per person,
-- absent until they set it up. encrypted_api_key uses the same master key as
-- provider keys, which is why a database backup is as sensitive as ever.
CREATE TABLE IF NOT EXISTS assistant_settings (
  user_id            TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  base_url           TEXT NOT NULL,
  encrypted_api_key  TEXT NOT NULL,
  model              TEXT NOT NULL,
  protocol           TEXT NOT NULL DEFAULT 'openai',
  extra_headers      TEXT NOT NULL DEFAULT '{}',
  -- The model's own parameters. Nullable throughout, and nullable is the
  -- default: absent means "do not send it", so a row written before these
  -- columns existed keeps making exactly the requests it used to.
  context_length     INTEGER,
  max_output_tokens  INTEGER,
  temperature        REAL,
  top_p              REAL,
  -- How hard the model thinks, as the effort level a vendor publishes.
  -- Text rather than a number, because minimal/low/medium/high is the spelling
  -- the APIs use and a scale of our own would need inventing values for it.
  -- Nullable, like the rest, so "not sent" stays a real answer.
  reasoning_effort   TEXT,
  -- Whether the model thinks, as the vendor's own switch. A separate column
  -- from reasoning_effort because the two are different fields on the wire for
  -- the vendors that have both, and a request that carries only the effort can
  -- never turn thinking off. Nullable, like every other parameter here: absent
  -- means the vendor decides, which on one of these models is its deepest and
  -- most expensive level rather than "off".
  thinking_type      TEXT,
  -- User-authored extra instructions appended after the built-in system prompt.
  system_prompt      TEXT,
  -- Free-form JSON merged into every Chat Completions request body.
  extra_params       TEXT NOT NULL DEFAULT '{}',
  -- Which credential the next turn spends, and the model the account path
  -- uses. Nullable on purpose: a row written before these existed has a key, a
  -- base URL and a model in it, which is exactly what "key" means, so NULL is
  -- read as the key path and nobody is moved.
  credential_mode    TEXT,
  account_model      TEXT,
  -- Per-user web-search preferences. NULL means "the default": search on, six
  -- results. NULL rather than a defaulted value because upgrading must not
  -- change what an existing assistant does.
  web_search_default INTEGER,
  web_search_limit   INTEGER,
  media_providers    TEXT NOT NULL DEFAULT '[]',
  realtime_config    TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

-- The one credential the assistant may spend on a user's behalf, authorised by
-- their *session* rather than by a pasted secret.
--
-- It points at an ordinary api_keys row on purpose. Usage and quota are
-- accounted per key (usage_logs.api_key_id is NOT NULL, usage_totals is keyed by
-- it), so the alternative — attributing assistant calls to no key at all —
-- would mean reworking the per-request hot path. Reusing a real row keeps every
-- existing check, whitelist and ledger entry working unchanged.
--
-- What makes it different from the other three kinds of row in this file is
-- that its plaintext is never generated, never stored and never shown: the
-- assistant holds the ApiKey object itself and calls the proxy in-process, so
-- there is no bearer token anywhere for anyone to copy. That is also why
-- "rebuild" is the only way to change it — there is nothing to re-read.
--
-- One row per user: the primary key *is* the "at most one" rule, so the limit
-- cannot drift from the data the way a checked-in counter could. Absent means
-- never created. "enabled" defaults to 1 because creating one is the user's
-- act of consent (see createAssistantCredential); the column still exists so
-- that turning it back off is a state the row remembers.
CREATE TABLE IF NOT EXISTS assistant_keys (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  api_key_id TEXT NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
  enabled    INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

-- Media the assistant produced, kept so the conversation can show it.
--
-- Without this the only thing a generated image or a spoken line ever was, both
-- to the reader and to the model, was a line of text: the upstream URL for
-- images, and a byte count for audio, whose bytes were then thrown away. Audio
-- has no URL at all, so there was nothing for a <audio> tag to point at and no
-- way to get one without paying for the same synthesis twice.
--
-- The bytes column is null when the upstream already gave us a durable link, which is
-- the normal case for images and video; the route then redirects rather than
-- proxying, so nothing large is stored. It is only populated for results that
-- have no URL of their own - audio, and images the vendor returned inline.
CREATE TABLE IF NOT EXISTS assistant_artifacts (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  thread_id    TEXT NOT NULL REFERENCES assistant_threads(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,
  url          TEXT,
  bytes        BLOB,
  content_type TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assistant_artifacts_thread ON assistant_artifacts(thread_id);

-- Temporary staging for chunked attachment uploads. The chat turn consumes a
-- completed upload into assistant_artifacts with the real thread id, so these
-- rows are short-lived and can be swept by age.
CREATE TABLE IF NOT EXISTS assistant_uploads (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size         INTEGER NOT NULL,
  total_chunks INTEGER NOT NULL,
  created_at   TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS assistant_upload_chunks (
  upload_id TEXT NOT NULL REFERENCES assistant_uploads(id) ON DELETE CASCADE,
  idx       INTEGER NOT NULL,
  data      BLOB NOT NULL,
  PRIMARY KEY (upload_id, idx)
);

-- Conversations. Threads are per user so one person's history can never be
-- read through another's id, and messages cascade with the thread.
CREATE TABLE IF NOT EXISTS assistant_threads (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  -- This conversation's web-search choice. NULL inherits the user's default;
  -- 0/1 is an explicit choice the composer made. The request also carries the
  -- value each turn, so the server never depends on this column alone.
  web_search  INTEGER,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assistant_threads_user ON assistant_threads(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS assistant_messages (
  id            TEXT PRIMARY KEY,
  thread_id     TEXT NOT NULL REFERENCES assistant_threads(id) ON DELETE CASCADE,
  role          TEXT NOT NULL,
  content       TEXT NOT NULL,
  -- What the model thought, when it thought. Kept apart from content because it
  -- arrives apart: most vendors send it in their own field, and the one that
  -- wraps it in the answer is unwrapped at the edge of the stream. Without this
  -- the reasoning shows during a turn and is gone after a reload.
  reasoning     TEXT,
  tool_calls    TEXT,
  tool_call_id  TEXT,
  tool_name     TEXT,
  attachments   TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assistant_messages_thread ON assistant_messages(thread_id, created_at);

-- Realtime voice conversations. Kept in their own table so the text
-- assistant's history and the voice mode's history stay independent lists even
-- though both belong to one account page.
CREATE TABLE IF NOT EXISTS assistant_realtime_threads (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  turns       TEXT NOT NULL DEFAULT '[]',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assistant_realtime_threads_user ON assistant_realtime_threads(user_id, updated_at DESC);

-- Changes the assistant wants to make, waiting for a human.
--
-- The assistant never writes provider configuration directly. It records an
-- intent here; the admin sees a rendered diff and decides. The args column is
-- the exact payload that will be applied, diff is the human-readable preview,
-- and the status moves pending -> applied / rejected / failed. Making the
-- step a row rather than a client-side dialog means a page refresh cannot lose
-- a pending change, and the applied payload is auditable after the fact.
CREATE TABLE IF NOT EXISTS assistant_actions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  target_id   TEXT,
  summary     TEXT NOT NULL,
  args        TEXT NOT NULL,
  diff        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending',
  result      TEXT,
  created_at  TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_assistant_actions_user ON assistant_actions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_assistant_actions_status ON assistant_actions(status, created_at DESC);

-- Async media jobs: a submitted generation that does not need a client to hold
-- the connection open. "request" is the normalized MediaRequestInput (uploads are
-- already data URLs), "result" is the payload the synchronous routes return, and
-- "expires_at" bounds how long a finished job is kept.
CREATE TABLE IF NOT EXISTS media_jobs (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  api_key_id  TEXT REFERENCES api_keys(id) ON DELETE SET NULL,
  capability  TEXT NOT NULL,
  model       TEXT NOT NULL,
  status      TEXT NOT NULL,
  request     TEXT NOT NULL,
  result      TEXT,
  error       TEXT,
  created_at  TEXT NOT NULL,
  started_at  TEXT,
  finished_at TEXT,
  expires_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_jobs_user ON media_jobs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_jobs_status ON media_jobs(status);

-- Operator announcements: a title, a body, a level, and the window in which it
-- is worth reading. Rows rather than one blob of text because an announcement
-- is a *thing with a lifetime* — the previous single string could not be
-- scheduled, could not expire, and could not be kept as history. The window
-- (starts_at/ends_at) is nullable on both sides: an announcement with
-- neither is live from the moment it is written until somebody takes it down.
CREATE TABLE IF NOT EXISTS announcements (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  level       TEXT NOT NULL DEFAULT 'info',
  pinned      INTEGER NOT NULL DEFAULT 0,
  enabled     INTEGER NOT NULL DEFAULT 1,
  starts_at   TEXT,
  ends_at     TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
-- The read that every logged-in page performs: "which announcements are live,
-- most important first". The pinned column sorts before recency.
CREATE INDEX IF NOT EXISTS idx_announcements_live ON announcements(enabled, pinned DESC, created_at DESC);
`;

// ---------------------------------------------------------------------------
// Connection
// ---------------------------------------------------------------------------

let db: Database | null = null;

const DB_GLOBAL_KEY = "__relayabSqlite";
type RelayGlobal = typeof globalThis & {
  [DB_GLOBAL_KEY]?: Database;
};

function resolvePath(): string {
  // RELAY_DB_PATH lets tests point at a temp file and lets the systemd unit
  // place the database outside the release directory so `git pull` and a
  // rebuild can never touch it. `:memory:` is honoured for tests.
  const configured = process.env.RELAY_DB_PATH?.trim();
  if (configured) return configured;

  // Default next to the repo, which is where the systemd unit runs from.
  // Single-node deployments can point RELAY_DB_PATH at a dedicated volume.
  return `${process.cwd()}/data/relayab.db`;
}

/**
 * The shared connection.
 *
 * Pinned to `globalThis` for the same reason the Redis client was: `next dev`
 * re-evaluates modules on every hot update, and a fresh `DatabaseSync` per
 * reload would leak file handles until the process runs out.
 */
export function getDb(): Database {
  const g = globalThis as RelayGlobal;
  if (db) return db;
  if (g[DB_GLOBAL_KEY]) {
    db = g[DB_GLOBAL_KEY];
    return db;
  }

  const path = resolvePath();
  if (path !== ":memory:") {
    // The directory may not exist on a fresh install; failing here with ENOENT
    // would surface as an opaque error on the first query.
    try {
      mkdirSync(dirname(path), { recursive: true });
    } catch (err) {
      throw new Error(
        `[relayab] Cannot create the directory for the database at ${dirname(path)}. ` +
          `RELAY_DB_PATH is set to ${path}. Inside a container this must be a ` +
          `mounted volume, not a host path — e.g. /data/relayab.db created by ` +
          `\`dokku storage:mount <app> /home/dokku/data/<app>:/data\`. ` +
          `A database left in the container's own filesystem is erased on every ` +
          `rebuild. (underlying error: ${err instanceof Error ? err.message : err})`,
      );
    }
  }

  const conn = new DatabaseSync(path);

  // WAL keeps readers from blocking the writer, which matters because the
  // proxy writes a usage row while a dashboard may be reading aggregates.
  // `busy_timeout` turns a lock collision into a short wait instead of an
  // immediate SQLITE_BUSY error.
  if (path !== ":memory:") {
    conn.exec("PRAGMA journal_mode = WAL");
  }
  conn.exec("PRAGMA foreign_keys = ON");
  conn.exec("PRAGMA busy_timeout = 5000");
  // Durability default is FULL; NORMAL is the usual WAL compromise and is
  // still crash-safe (only a power loss can lose the last commit).
  conn.exec("PRAGMA synchronous = NORMAL");

  conn.exec(SCHEMA);
  for (const col of ADDED_COLUMNS) addColumnIfMissing(conn, col);
  // Recorded for the first migration that needs it; harmless while unused.
  conn.prepare("INSERT OR IGNORE INTO schema_version (version) VALUES (1)").run();
  applyDataMigrations(conn);

  db = conn;
  g[DB_GLOBAL_KEY] = conn;
  return conn;
}

/**
 * Data migrations, in version order.
 *
 * `schema_version` holds the version the database is **at**; a version that is
 * missing means the migration that introduced it has not run yet. Each one runs
 * exactly once, and is written so that running it twice would be harmless —
 * a migration that is not idempotent is a migration that can half-run.
 */
const DATA_MIGRATIONS: ReadonlyArray<{ version: number; apply: (conn: Database) => void }> = [
  {
    /**
     * v2 — the feature-wide search switch becomes the provider rows.
     *
     * There used to be a switch beside the provider list that turned web
     * search off for the whole deployment. It was a second source of truth for
     * a fact the rows already carry: "is this backend wanted right now?".
     *
     * The switch is gone, and the state it held is moved into the rows it
     * governed — a deployment that had switched search off gets all of its
     * provider rows disabled, which is what "off" meant to it, and what the
     * operator sees afterwards. Without this, such a deployment would have
     * woken up with search on.
     */
    version: 2,
    apply: (conn) => {
      conn.exec(`
        UPDATE search_providers
           SET enabled = 0
         WHERE enabled = 1
           AND EXISTS (
             SELECT 1 FROM settings WHERE key = 'searchEnabled' AND value = 'false'
           )
      `);
    },
  },
  {
    /**
     * v3 — every search service gets a name a client can ask for.
     *
     * The rows that existed before the name was a thing have none, and a
     * service nobody can name is a service nobody can choose: the catalogue
     * would list it with an empty id and a client asking for it would be
     * told there is no such service.
     *
     * So each of them is given one, derived from its display name — "自建
     * SearXNG" becomes `searxng` — and the derivation happens **here**, once,
     * so the name is stored and stays put when the display name is later
     * edited. A name that is computed on every read would change under the
     * clients that had already learned it.
     */
    version: 3,
    apply: (conn) => {
      const rows = conn
        .prepare("SELECT id, name, kind, service_id FROM search_providers")
        .all() as Array<{ id: string; name: string; kind: string; service_id: string }>;
      const taken = new Set<string>();
      for (const row of rows) {
        if (row.service_id) {
          taken.add(row.service_id);
        }
      }
      for (const row of rows) {
        if (row.service_id) continue;
        const serviceId = uniqueServiceId(slugifyServiceId(row.name, row.kind), taken);
        taken.add(serviceId);
        conn.prepare("UPDATE search_providers SET service_id = ? WHERE id = ?").run(serviceId, row.id);
      }
    },
  },
  {
    /**
     * v4 — every provider row gets a route table.
     *
     * The table became the answer about routing, and until every row had one,
     * a row without one was answered by the columns that came before it. That
     * is how a provider whose every surface had been switched off came back
     * switched **on**: the table saying "nothing is served" was stored as an
     * empty array, and an empty array read as "this row predates the table".
     *
     * So the stored form is complete from now on — four entries, always — and
     * this migration gives every row one. **What it writes is exactly what the
     * row was being read as before**, so not one provider changes its traffic:
     *
     *  - a row that already has a table keeps it, completed with the surfaces
     *    it does not mention (which read as "not served" already);
     *  - a row that has none gets the table its mode or its columns imply.
     *
     * The columns are re-derived from the table at the same time, so from here
     * on the two cannot disagree.
     */
    version: 4,
    apply: (conn) => {
      const rows = conn
        .prepare(
          `SELECT id, kind, surface_routes, protocol_mode, upstream_dialects,
                  upstream_format, openai_enabled, anthropic_enabled, anthropic_mode
             FROM providers`,
        )
        .all() as Array<{
        id: string;
        kind: string;
        surface_routes: string | null;
        protocol_mode: string | null;
        upstream_dialects: string | null;
        upstream_format: string;
        openai_enabled: number;
        anthropic_enabled: number;
        anthropic_mode: string | null;
      }>;

      for (const row of rows) {
        const legacy = {
          upstreamFormat: row.upstream_format,
          openaiEnabled: row.openai_enabled === 1,
          anthropicEnabled: row.anthropic_enabled === 1,
          anthropicMode: row.anthropic_mode,
          kind: row.kind,
        };
        const stored = parseRoutes(parseJson<string[]>(String(row.surface_routes ?? "[]"), []));
        const routes =
          stored ??
          resolveRoutes({
            protocolMode: row.protocol_mode,
            upstreamDialects: parseJson<string[]>(String(row.upstream_dialects ?? "[]"), []),
          }) ??
          routesFor(legacy, null);
        const flags = derivedFaceFlags(routes);
        conn
          .prepare(
            `UPDATE providers
                SET surface_routes = ?, upstream_format = ?, openai_enabled = ?,
                    anthropic_enabled = ?, anthropic_mode = ?
              WHERE id = ?`,
          )
          .run(
            JSON.stringify(serializeRoutes(routes)),
            flags.upstreamFormat,
            flags.openaiEnabled ? 1 : 0,
            flags.anthropicEnabled ? 1 : 0,
            flags.anthropicMode,
            row.id,
          );
      }
    },
  },
  {
    /**
     * v5 — an async job keeps the upstream task id.
     *
     * The vendor's task keeps running whether or not this process does, so the
     * id is what makes a job resumable after a restart: without it the only
     * honest thing to do with a running row is fail it (job_interrupted).
     * provider_id pins the vendor the id belongs to — a model re-pointed at
     * another provider must not be polled with the new credentials.
     */
    version: 5,
    apply: (conn) => {
      const columns = new Set(
        (conn.prepare("PRAGMA table_info(media_jobs)").all() as Array<{ name?: string }>).map((c) =>
          String(c.name ?? ""),
        ),
      );
      if (!columns.has("upstream_task_id")) {
        conn.exec("ALTER TABLE media_jobs ADD COLUMN upstream_task_id TEXT");
      }
      if (!columns.has("provider_id")) {
        conn.exec("ALTER TABLE media_jobs ADD COLUMN provider_id TEXT");
      }
      if (!columns.has("poll_owner")) {
        conn.exec("ALTER TABLE media_jobs ADD COLUMN poll_owner TEXT");
      }
      conn.exec("CREATE INDEX IF NOT EXISTS idx_media_jobs_upstream ON media_jobs(upstream_task_id)");
    },
  },
  {
    /**
     * v6 — media providers declare how they are spoken to.
     *
     * `advanced` (a hand-written spec) is what every existing row is, including
     * the ones loaded from a template: the distinction between "simple" and
     * "advanced" is about how the operator maintains the spec, and nothing
     * recorded that. `passthrough`/`restricted` are the new verbatim modes.
     */
    version: 6,
    apply: (conn) => {
      const columns = new Set(
        (conn.prepare("PRAGMA table_info(media_providers)").all() as Array<{ name?: string }>).map((c) =>
          String(c.name ?? ""),
        ),
      );
      if (!columns.has("mode")) {
        conn.exec("ALTER TABLE media_providers ADD COLUMN mode TEXT NOT NULL DEFAULT 'advanced'");
      }
      if (!columns.has("passthrough_paths")) {
        conn.exec("ALTER TABLE media_providers ADD COLUMN passthrough_paths TEXT NOT NULL DEFAULT '[]'");
      }
    },
  },
  {
    /**
     * v7 — the one docs announcement becomes the first announcement row.
     *
     * `settings.announcement` was a single string the public docs page printed
     * above the catalogue. It could not be scheduled, could not expire, could
     * not be taken down without erasing the text, and logged-in users never saw
     * it at all.
     *
     * The rows replace it, so the stored text has to move with it: an operator
     * who had written something there would otherwise redeploy into a docs page
     * that had gone quiet, with the text still sitting in a settings key nothing
     * reads any more. It is migrated as one announcement, enabled, with no
     * window — which is exactly what it was: live from when it was written until
     * somebody removed it.
     *
     * The first line becomes the title because a row needs one and the old field
     * had none; the body keeps the **whole** text, first line included, so
     * nothing is lost if that first line was the sentence that mattered. The
     * settings row is deleted afterwards, which is also what makes this
     * idempotent.
     */
    version: 7,
    apply: (conn) => {
      const row = conn
        .prepare("SELECT value FROM settings WHERE key = 'announcement'")
        .get() as { value: string } | undefined;
      const text = String(row?.value ?? "").trim();
      if (text) {
        const firstLine = text.split("\n")[0].trim();
        const title = (firstLine || text).slice(0, 120);
        const now = new Date().toISOString();
        conn
          .prepare(
            `INSERT INTO announcements
               (id, title, body, level, pinned, enabled, starts_at, ends_at, created_at, updated_at)
             VALUES (?, ?, ?, 'info', 0, 1, NULL, NULL, ?, ?)`,
          )
          .run(`ann_${now.replace(/[^0-9]/g, "").slice(0, 17)}`, title, text, now, now);
      }
      conn.prepare("DELETE FROM settings WHERE key = 'announcement'").run();
    },
  },
  {
    /**
     * v8 — grants stop outliving the models they name.
     *
     * Removing a model from a provider used to leave its name in every grant
     * that mentioned it. The account stayed "allowed" a model no provider
     * serves, the user page showed it under 「其他模型」, and nothing in the
     * picker could take it off — because the picker only knows the catalogue.
     *
     * Re-running is harmless: the prune is a fixed point, and the version row
     * keeps it from running at all after the first time.
     */
    version: 8,
    apply: (conn) => {
      pruneUnknownModels(conn);
    },
  },
  {
    /**
     * v9 — groups stop carrying quota.
     *
     * Quota and the active-key cap are what an account *has*, not which models
     * it *may use*. Keeping them on the template made the group screen read
     * like a place to set a member's balance, and every group edit silently
     * re-granted quota — overwriting recharges an admin had made by hand.
     *
     * Members keep whatever their own rows already carry: those values were
     * copied at assignment and are not touched here.
     */
    version: 9,
    apply: (conn) => {
      dropColumnIfPresent(conn, "user_groups", "quota_type");
      dropColumnIfPresent(conn, "user_groups", "quota_limit");
      dropColumnIfPresent(conn, "user_groups", "max_active_keys");
    },
  },
  {
    /**
     * v10 — unrestricted scope stops being spelled "[]".
     *
     * `allowed_models` and `allowed_search_providers` used to read an empty
     * array as "no additional restriction". That made "allow nothing"
     * unstatable: an operator who unchecked every item on purpose granted
     * everything instead. The two meanings are split apart — the JSON text
     * `null` is "no restriction was set", `[]` is "nothing is allowed" — and
     * enforcement follows suit.
     *
     * **What this writes is exactly what each row was already being read as**:
     * every `[]` the old code could produce meant unrestricted — the column
     * defaults, the group save, the all-toggles — so each becomes `null` and
     * not one account changes access. A deliberate allow-nothing could not
     * exist under the old reading, so nothing that meant it is lost. Plans are
     * untouched: `[]` there has always meant "no plan may be keyed".
     *
     * Re-running is harmless: `null` rows are not `[]` anymore, and the
     * version row keeps this from running at all after the first time.
     */
    version: 10,
    apply: (conn) => {
      conn.exec(`
        UPDATE users SET allowed_models = 'null' WHERE allowed_models = '[]';
        UPDATE users
           SET allowed_search_providers = 'null'
         WHERE allowed_search_providers = '[]';
        UPDATE user_groups SET allowed_models = 'null' WHERE allowed_models = '[]';
        UPDATE user_groups
           SET allowed_search_providers = 'null'
         WHERE allowed_search_providers = '[]';
      `);
    },
  },
  {
    /**
     * v11 — protocol modes are rebuilt around preset / custom / passthrough.
     *
     * The old text vocabulary (`simple` / `advanced`) is folded onto the new
     * one, and the media vocabulary (`spec` / `advanced` / `simple` /
     * `restricted`) onto `custom` / `passthrough`. New rows only ever write the
     * new values; this migration keeps existing rows routable without asking
     * the operator to re-enter them.
     */
    version: 11,
    apply: (conn) => {
      conn.exec(`
        UPDATE providers SET protocol_mode = 'custom'
         WHERE protocol_mode = 'simple';
        UPDATE providers SET protocol_mode = 'preset'
         WHERE protocol_mode = 'advanced' AND COALESCE(upstream_dialects, '[]') NOT IN ('', '[]');
        UPDATE providers SET protocol_mode = 'custom'
         WHERE protocol_mode = 'advanced';
        UPDATE providers SET protocol_mode = 'custom'
         WHERE protocol_mode IS NULL;
      `);
      conn.exec(`
        UPDATE media_providers SET mode = 'custom'
         WHERE mode IN ('spec', 'advanced', 'simple');
        UPDATE media_providers SET mode = 'passthrough'
         WHERE mode = 'restricted';
      `);
    },
  },
  {
    /**
     * v12 — raw passthrough becomes the default, protocol translation is beta.
     *
     * Every provider that answered at least one surface keeps answering the
     * same client protocols, but now natively: its route table is turned into
     * the matching passthrough routes and those dialects are stored in
     * `upstream_dialects`. Translation and parameter rules remain available as
     * the opt-in beta mode. Providers that answered nothing are left alone so
     * "all interfaces off" is not silently turned into a working provider.
     */
    version: 12,
    apply: (conn) => {
      const rows = conn
        .prepare(
          `SELECT id, kind, protocol_mode, upstream_dialects, surface_routes,
                  upstream_format, openai_enabled, anthropic_enabled, anthropic_mode
             FROM providers`,
        )
        .all() as Array<{
        id: string;
        kind: string;
        protocol_mode: string | null;
        upstream_dialects: string | null;
        surface_routes: string | null;
        upstream_format: string | null;
        openai_enabled: number | null;
        anthropic_enabled: number | null;
        anthropic_mode: string | null;
      }>;

      for (const row of rows) {
        const storedDialects = parseJson<string[]>(String(row.upstream_dialects ?? "[]"), []);
        const storedRoutes = parseJson<string[]>(String(row.surface_routes ?? "[]"), []);
        const parsedStored = parseRoutes(storedRoutes);
        /**
         * A row that was already in passthrough before v12 used the old
         * "empty dialects = all four surfaces" spelling, and its stored table
         * carries all four passthrough entries. Read those entries before the
         * new empty-is-nothing rule would silently take the row offline.
         */
        const wasPassthrough = row.protocol_mode === "passthrough";
        const inferredFromStored = parsedStored ? dialectsOf(parsedStored) : [];
        const before = wasPassthrough
          ? parsedStored
            ? parsedStored
            : routesFor(
                {
                  upstreamFormat: row.upstream_format,
                  openaiEnabled: row.openai_enabled === null ? null : row.openai_enabled === 1,
                  anthropicEnabled: row.anthropic_enabled === null ? null : row.anthropic_enabled === 1,
                  anthropicMode: row.anthropic_mode,
                  kind: row.kind,
                },
                null,
              )
          : routesOf({
              protocolMode: row.protocol_mode,
              upstreamDialects: storedDialects,
              surfaceRoutes: storedRoutes,
              upstreamFormat: row.upstream_format,
              openaiEnabled: row.openai_enabled === null ? null : row.openai_enabled === 1,
              anthropicEnabled: row.anthropic_enabled === null ? null : row.anthropic_enabled === 1,
              anthropicMode: row.anthropic_mode,
              kind: row.kind,
            });
        const served = Object.values(before).some((route) => route.kind !== "unsupported");
        if (!served) continue;
        let dialects: Dialect[] = wasPassthrough
          ? storedDialects.length > 0
            ? (storedDialects as Dialect[])
            : inferredFromStored.length > 0
              ? inferredFromStored
              : dialectsOf(before)
          : dialectsOf(before);
        if (dialects.length === 0) {
          dialects = storedDialects as Dialect[];
        }
        if (dialects.length === 0) {
          dialects = [
            row.kind === "anthropic"
              ? "anthropic"
              : row.kind === "gemini"
                ? "gemini"
                : "chat",
          ];
        }
        const after = passthroughRoutes(dialects);
        const flags = derivedFaceFlags(after);
        conn
          .prepare(
            `UPDATE providers
                SET protocol_mode = 'passthrough', upstream_dialects = ?,
                    surface_routes = ?, upstream_format = ?, openai_enabled = ?,
                    anthropic_enabled = ?, anthropic_mode = ?
              WHERE id = ?`,
          )
          .run(
            JSON.stringify(dialects),
            JSON.stringify(serializeRoutes(after)),
            flags.upstreamFormat,
            flags.openaiEnabled ? 1 : 0,
            flags.anthropicEnabled ? 1 : 0,
            flags.anthropicMode,
            row.id,
          );
      }
    },
  },
];

function applyDataMigrations(conn: Database): void {
  const current = conn.prepare("SELECT MAX(version) AS version FROM schema_version").get() as
    | { version: number | null }
    | undefined;
  const from = Number(current?.version ?? 0);
  for (const migration of DATA_MIGRATIONS) {
    if (migration.version <= from) continue;
    migration.apply(conn);
    conn.prepare("INSERT OR IGNORE INTO schema_version (version) VALUES (?)").run(migration.version);
  }
}

/**
 * Columns added after the first release.
 *
 * `CREATE TABLE IF NOT EXISTS` cannot widen a table that already exists, so a
 * deployed database would keep the old shape and every query naming one of
 * these would fail at runtime — long after the build that introduced it had
 * gone green, and only on the deployment that actually had old data. Adding a
 * column is the one migration SQLite has no `IF NOT EXISTS` for, so the table
 * is asked instead.
 */
const ADDED_COLUMNS: ReadonlyArray<{ table: string; column: string; type: string }> = [
  // Files the user attached to a message. A JSON array of artefact references,
  // beside `content` rather than inside it, for the same reason tool artefacts
  // are not: the model's context and the stored transcript should not grow by
  // however large someone's screenshot is.
  { table: "assistant_messages", column: "attachments", type: "TEXT" },
  // The provider's wire protocol, as one JSON document. `TEXT` and not a
  // validated blob: the shape is an operator-authored tree, and `parseTextSpec`
  // is the authority on it. Null means "no protocol, forward everything".
  { table: "providers", column: "text_spec", type: "TEXT" },
  // Replaces the single `text_spec`: one entry per compatibility interface the
  // provider serves. Kept as a separate migration because `ADD COLUMN` cannot
  // drop the old one, and a row that still has a single document is read as a
  // one-entry list — so a provider configured before this is not orphaned.
  { table: "providers", column: "text_specs", type: "TEXT" },
  // Which of the two configurations is in effect. Nullable on purpose: NULL
  // means "this row predates the choice, keep doing what it did", which is not
  // the same statement as 'simple' and must not be back-filled to it.
  { table: "providers", column: "active_mode", type: "TEXT" },
  // How the Anthropic face is served: the vendor's own /v1/messages endpoint,
  // or the gateway's own translation. 'native' is the default, so every row
  // written before this column keeps exactly the behaviour it had — which
  // matters, because the other mode is a different thing entirely rather than
  // a newer spelling of the same one.
  { table: "providers", column: "anthropic_mode", type: "TEXT NOT NULL DEFAULT 'native'" },
  // How each client surface reaches this provider: one entry per surface, each
  // saying "not answered", "passed through as it arrived" or "routed to a
  // dialect". Null means "this row predates the table", and the columns that
  // came before it are read instead — so upgrading cannot change a provider's
  // traffic, only what the editor writes from now on.
  { table: "providers", column: "surface_routes", type: "TEXT" },
  // Which configuration is in effect: `simple` (the route table decides), or
  // `advanced` (the upstream is declared apart from the downstream and each
  // surface gets its own adaptation document). Null means "this row predates the
  // choice, keep doing what it did".
  { table: "providers", column: "protocol_mode", type: "TEXT" },
  // The dialects the vendor's own API speaks — the upstream, declared apart
  // from the downstream. Only advanced mode reads it.
  { table: "providers", column: "upstream_dialects", type: "TEXT" },
  // Optional OpenAI Realtime WebSocket address for transparent passthrough.
  // NULL means the gateway serves /v1/realtime with its text / audio pipeline.
  { table: "providers", column: "realtime_url", type: "TEXT" },
  // The built-in media template a `preset` provider follows. Empty for custom
  // and passthrough rows; the template's specs are stored on save so an
  // operator's edits are not overwritten by a later template change.
  { table: "media_providers", column: "preset_id", type: "TEXT NOT NULL DEFAULT ''" },
  // The user's preferred Realtime model. NULL follows the deployment default
  // configured in the admin settings.
  { table: "users", column: "realtime_model", type: "TEXT" },
  // What the upstream served from, and wrote into, its own prompt cache. Two
  // columns rather than one because they are opposite events that look alike in
  // a usage table, and because only the read is a discount. Nullable so "this
  // vendor reported no cache" stays distinguishable from "0 cached".
  { table: "usage_logs", column: "cached_prompt_tokens", type: "INTEGER" },
  { table: "usage_logs", column: "cache_write_tokens", type: "INTEGER" },
  // The same three facts on `usage_totals`, which is where the all-time figures
  // come from. Without them that view could not produce a cache hit rate at all,
  // and the only honest-looking thing it had to say was 「未上报」 — which claims
  // the vendor never reported a cache, rather than saying this view cannot see
  // one. Two views of the same deployment disagreeing about the same vendor is
  // worse than either number being wrong.
  { table: "usage_totals", column: "cached_prompt_tokens", type: "INTEGER" },
  { table: "usage_totals", column: "cache_reported_prompt_tokens", type: "INTEGER" },
  { table: "usage_totals", column: "cache_reported_requests", type: "INTEGER" },
  // The assistant's model parameters. All four nullable and all four default
  // to null, so upgrading cannot change the requests an existing assistant
  // makes — the failure mode of a defaulted sampling parameter is a model
  // that quietly answers differently after a deploy.
  { table: "assistant_settings", column: "context_length", type: "INTEGER" },
  { table: "assistant_settings", column: "max_output_tokens", type: "INTEGER" },
  { table: "assistant_settings", column: "temperature", type: "REAL" },
  { table: "assistant_settings", column: "top_p", type: "REAL" },
  { table: "assistant_messages", column: "reasoning", type: "TEXT" },
  { table: "assistant_settings", column: "reasoning_effort", type: "TEXT" },
  // Whether the model thinks at all, as opposed to how hard. A separate column
  // because on several vendors the two are different fields: MiniMax tunes depth
  // with `reasoning_effort` but switches thinking with `thinking.type`, and a
  // request that can only carry the first can never turn thinking off. Folding
  // them into one value would have to invent a vocabulary the vendors do not
  // share.
  { table: "assistant_settings", column: "thinking_type", type: "TEXT" },
  // Advanced request configuration: a custom system prompt appended after the
  // built-in one, and free-form JSON merged into the Chat Completions body.
  { table: "assistant_settings", column: "system_prompt", type: "TEXT" },
  { table: "assistant_settings", column: "extra_params", type: "TEXT NOT NULL DEFAULT '{}'" },
  // Which credential the assistant spends, and the model it spends it on for
  // the account path. Both nullable so that upgrading cannot move anybody: NULL
  // reads as the key path, which is what every existing row is.
  { table: "assistant_settings", column: "credential_mode", type: "TEXT" },
  { table: "assistant_settings", column: "account_model", type: "TEXT" },
  // Web-search preferences and the per-conversation choice. All nullable:
  // NULL means "use the default", which is exactly what a row written before
  // these existed should mean.
  { table: "assistant_settings", column: "web_search_default", type: "INTEGER" },
  { table: "assistant_settings", column: "web_search_limit", type: "INTEGER" },
  // The user's own search service: one complete endpoint URL, and the key for
  // it encrypted with the deployment's master key. Nullable throughout — a
  // null address means "no service of my own", which is what every existing
  // row means, so an upgrade changes nobody's behaviour.
  { table: "assistant_settings", column: "search_base_url", type: "TEXT" },
  { table: "assistant_settings", column: "encrypted_search_api_key", type: "TEXT" },
  // Which search backend the assistant uses. NULL means "the old rule": the
  // user's own service when there is an address, the deployment's otherwise.
  // "deployment" is the explicit "not mine, even though I have one" — the
  // state a user needs when their own service is down for a while and they
  // still want the assistant to search.
  { table: "assistant_settings", column: "search_source", type: "TEXT" },
  // Which of the deployment's search services the assistant searches with, by
  // its client-visible name. NULL means "the deployment's default one", which
  // is what every account had before the services could be named at all.
  { table: "assistant_settings", column: "search_service_id", type: "TEXT" },
  // Per-user media providers (JSON array) and Realtime configuration (JSON
  // object) for the assistant. Both default to "not configured" so upgrading
  // preserves every existing assistant's behaviour.
  { table: "assistant_settings", column: "media_providers", type: "TEXT NOT NULL DEFAULT '[]'" },
  { table: "assistant_settings", column: "realtime_config", type: "TEXT" },
  { table: "assistant_threads", column: "web_search", type: "INTEGER" },
  // Per-provider search price. Rows created before this existed keep the
  // previous global default of one credit rather than becoming free.
  { table: "search_providers", column: "credits_per_call", type: "INTEGER NOT NULL DEFAULT 1" },
  // The search adapter protocol. Empty for every existing row, which reads as
  // "use the built-in template this row's kind names" — so an upgrade cannot
  // change what a single request looks like.
  { table: "search_providers", column: "spec", type: "TEXT NOT NULL DEFAULT ''" },
  // The name a **client** uses to ask for this search service, the way a model
  // name is what a client uses to ask for a chat model. Empty for rows written
  // before this existed: they are still the deployment's service, they just
  // cannot be named yet.
  { table: "search_providers", column: "service_id", type: "TEXT NOT NULL DEFAULT ''" },
  // Which of the deployment's search services this account may use, by their
  // client-visible names. The JSON text `null` is the column default, which
  // reads as "no additional restriction" — the same statement `allowed_models`
  // makes — so every existing row keeps the access it already had and an
  // upgrade cannot quietly take search away from anybody.
  { table: "users", column: "allowed_search_providers", type: "TEXT NOT NULL DEFAULT 'null'" },
  // Which subscription plans this account may reach, by plan id. Empty means
  // "no plan may be keyed" — the fail-closed answer, the same one the
  // enforcement (`includes`) always gave, so an upgrade changes nobody's reach.
  { table: "users", column: "allowed_plans", type: "TEXT NOT NULL DEFAULT '[]'" },
  // The plan a key belongs to. NULL for an ordinary relay key; set for a key
  // minted on the plans page, which is a *second kind of credential* rather
  // than a relay key with extra rights: it names the upstream account its
  // requests go to, and it is never charged against the relay balance. Keeping
  // it on the key is what lets a client be handed nothing but an address and a
  // secret — the address is the ordinary `/v1`, the secret picks the plan.
  { table: "api_keys", column: "plan_id", type: "TEXT" },
  // The addresses one plan answers on, one per gateway host, as JSON. Empty for
  // every row written before plans could hold several: a row's `base_url` still
  // is the single address it forwards to, so `rowToPlan` synthesises that
  // catch-all instead of leaving the plan unroutable after an upgrade.
  { table: "plans", column: "upstreams", type: "TEXT NOT NULL DEFAULT '[]'" },
  // The model name a local plan's clients call. Empty on every passthrough
  // plan, and on every row written before local plans existed — which is the
  // same thing, so no migration has to touch a single row: `isLocalPlan` reads
  // `kind`, and only a row an operator deliberately made local is one.
  { table: "plans", column: "local_model", type: "TEXT NOT NULL DEFAULT ''" },
  // The `(provider, model)` pairs a local plan spreads its traffic over, as
  // JSON. Empty on passthrough plans and on every pre-existing row; a local
  // plan saved without one is refused at the repository, so an empty pool on a
  // local row can only mean a hand-edited database.
  { table: "plans", column: "pool", type: "TEXT NOT NULL DEFAULT '[]'" },
  // What a local plan is for. Existing local rows are high-concurrency
  // translation services, which is what the default names; passthrough rows
  // leave it empty and the reader ignores it.
  { table: "plans", column: "local_type", type: "TEXT NOT NULL DEFAULT 'translation'" },
  // Request parameters a local plan forces into every call, as JSON. Empty on
  // passthrough plans and on local rows that keep the client's own body.
  { table: "plans", column: "parameters", type: "TEXT NOT NULL DEFAULT '{}'" },
  // The group an account is assigned to, if any. NULL for a hand-managed
  // account and for every row written before groups existed. No foreign key:
  // SQLite cannot add one to an existing table, so `deleteGroup` unbinds its
  // members in the repository instead.
  { table: "users", column: "group_id", type: "TEXT" },
  // Dismissal state for the dashboard's "enable the AI assistant key" callout.
  // `muted` is the account-level "don't show again"; `closed` is the close
  // button, cleared when the credential is next enabled so a later disable
  // brings the reminder back once.
  { table: "users", column: "assistant_prompt_muted", type: "INTEGER NOT NULL DEFAULT 0" },
  { table: "users", column: "assistant_prompt_closed", type: "INTEGER NOT NULL DEFAULT 0" },
];

function addColumnIfMissing(
  conn: Database,
  { table, column, type }: { table: string; column: string; type: string },
): void {
  const existing = conn.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (existing.length === 0 || existing.some((c) => c.name === column)) return;
  // The table and column names are literals in ADDED_COLUMNS, never input.
  conn.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}

/**
 * Drop a column a later design removed from a table.
 *
 * The old column was `NOT NULL` without a default, so leaving it in place would
 * make every insert that no longer names it fail — it has to go, not just stop
 * being read. Names are literals in DATA_MIGRATIONS, never input.
 */
function dropColumnIfPresent(conn: Database, table: string, column: string): void {
  const existing = conn.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!existing.some((c) => c.name === column)) return;
  conn.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
}

/** Test-only: drop the cached handle so the next call reopens. */
export function __resetDbForTest(): void {
  const g = globalThis as RelayGlobal;
  try {
    g[DB_GLOBAL_KEY]?.close();
  } catch {
    // Already closed, or never opened -nothing to do.
  }
  db = null;
  delete g[DB_GLOBAL_KEY];
}

// ---------------------------------------------------------------------------
// Transaction helper
// ---------------------------------------------------------------------------

/**
 * Which async context owns the open transaction, if any.
 *
 * It used to be a module counter, which is wrong in a way that only shows up
 * under load: `fn` awaits, so while one request is inside its transaction
 * another request runs, sees a depth of 1, and concludes it is a nested call.
 * It is not. It got no `BEGIN` of its own, its writes went into someone else's
 * transaction, and it returned success — which the first request's `ROLLBACK`
 * then discarded, leaving a caller holding a success for work that was never
 * committed.
 *
 * `AsyncLocalStorage` carries ownership along the continuation, so a nested
 * call is one made by the *same* request and nobody else's.
 */
const txStore = new AsyncLocalStorage<{ owned: true }>();

/**
 * Serialises transactions, because the connection cannot run two at once.
 *
 * SQLite allows one writer, and this is a single shared connection rather than
 * a pool, so a second `BEGIN IMMEDIATE` does not queue — it fails outright
 * with "cannot start a transaction within a transaction". That is not a new
 * problem introduced by fixing the depth counter; it is what the counter was
 * hiding. One at a time is the correct behaviour for this database, so the
 * queue below turns a hard failure into a wait.
 *
 * Held only for the length of `fn`, so the transactions that matter — the ones
 * that read, merge and write — stay short. Anything long-running belongs
 * outside.
 */
let txLock: Promise<unknown> = Promise.resolve();

async function acquireTxLock(): Promise<() => void> {
  let release!: () => void;
  const mine = new Promise<void>((r) => {
    release = r;
  });
  const previous = txLock;
  txLock = txLock.then(() => mine);
  await previous;
  return release;
}

/**
 * Run `fn` inside an IMMEDIATE transaction.
 *
 * IMMEDIATE (not DEFERRED) so the write lock is taken up front: a deferred
 * transaction that upgrades mid-way can fail with SQLITE_BUSY_SNAPSHOT, which
 * is exactly the race the bootstrap and quota paths hit when two requests land
 * at once.
 *
 * Nested calls join the outer transaction rather than failing, so a helper can
 * be reused from inside a larger atomic block.
 */
export async function withTransaction<T>(fn: () => T | Promise<T>): Promise<T> {
  // Ours: the caller is inside the transaction we own.
  if (txStore.getStore()) return await fn();

  // Someone else's: wait rather than join. Joining would put this work in a
  // transaction that another request controls, and it may yet roll back.
  const release = await acquireTxLock();
  try {
    const conn = getDb();
    conn.exec("BEGIN IMMEDIATE");
    return await txStore.run({ owned: true }, async () => {
      try {
        const result = await fn();
        conn.exec("COMMIT");
        return result;
      } catch (err) {
        try {
          conn.exec("ROLLBACK");
        } catch {
          // Rollback failing means the transaction was already aborted; the
          // original error is the one worth surfacing.
        }
        throw err;
      }
    });
  } finally {
    release();
  }
}

// ---------------------------------------------------------------------------
// Row -entity mapping
// ---------------------------------------------------------------------------

/** node:sqlite has no boolean binding; normalise explicitly. */
export const toDbBool = (v: boolean): number => (v ? 1 : 0);
export const fromDbBool = (v: unknown): boolean => Number(v) === 1;

function parseJson<T>(raw: string, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    // A corrupt column must not take down the whole read. Fall back and let
    // the Zod schema apply its own defaults/validation.
    return fallback;
  }
}

/**
 * Read a scope column that distinguishes "unrestricted" from "nothing".
 *
 * The column is `TEXT NOT NULL`, so "unrestricted" is stored as the JSON text
 * `null` (what `JSON.stringify(null)` writes) rather than as SQL NULL. This
 * helper is the only place that knows that: it returns `null` for that text,
 * the array for a JSON array, and `[]` for anything unreadable.
 *
 * A corrupt column falls back to `[]` on purpose. It used to fall back to `[]`
 * while `[]` meant "everything", which turned one bad byte into a full grant;
 * with `[]` meaning "nothing", the same fallback fails closed.
 */
function parseNullableStringArray(raw: string): string[] | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (value === null) return null;
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

/**
 * Drop granted model names that the catalogue no longer serves.
 *
 * A grant is only meaningful against a catalogue: it says "this account may
 * call these models", and a model that no provider maps is not one of them.
 * Deleting a model used to leave its name in every grant that mentioned it,
 * which left the account advertised as allowed a model nobody serves — the
 * 「其他模型」 bucket on the user page, with no checkbox to remove it.
 *
 * Callers are the provider repository (after a mapping or a provider changes)
 * and the v8 data migration (to clean up rows that predate the repository
 * guard). It is a fixed point: a second run rewrites nothing.
 *
 * A **key's** grant that would be pruned to empty is left alone. On api_keys
 * `[]` means "no extra restriction on top of the owner's scope", so emptying
 * a non-empty grant would widen the key to the whole catalogue — the exact
 * opposite of removing a model. Keeping the stale name is inert: no provider
 * routes it, and the user page can now show and remove it. On users and
 * user_groups `[]` means "nothing", so pruning may empty those grants safely.
 *
 * Returns the number of rows rewritten, for tests.
 */
export function pruneUnknownModels(conn: Database): number {
  const known = new Set<string>();
  const addKeys = (raw: unknown) => {
    for (const name of Object.keys(parseJson<Record<string, unknown>>(String(raw ?? "{}"), {}))) {
      known.add(name);
    }
  };
  for (const row of conn.prepare("SELECT model_mapping FROM providers").all() as Array<{
    model_mapping?: string;
  }>) {
    addKeys(row.model_mapping);
  }
  for (const row of conn.prepare("SELECT models FROM media_providers").all() as Array<{
    models?: string;
  }>) {
    addKeys(row.models);
  }

  let rewritten = 0;
  // The three table names are literals, never input.
  for (const table of ["users", "user_groups", "api_keys"] as const) {
    const rows = conn
      .prepare(`SELECT id, allowed_models FROM ${table}`)
      .all() as Array<{ id: string; allowed_models?: string }>;
    for (const row of rows) {
      // On api_keys `[]` still means "no extra restriction", so rewriting it
      // would widen the key; only users and user_groups store "nothing" there.
      if (table !== "api_keys") {
        const parsed = parseNullableStringArray(String(row.allowed_models ?? "null"));
        if (parsed === null) continue;
        const next = parsed.filter((model) => known.has(model));
        if (next.length === parsed.length) continue;
        conn
          .prepare(`UPDATE ${table} SET allowed_models = ? WHERE id = ?`)
          .run(JSON.stringify(next), row.id);
        rewritten += 1;
        continue;
      }
      const current = parseJson<string[]>(String(row.allowed_models ?? "[]"), []);
      const next = current.filter((model) => known.has(model));
      if (next.length === current.length || next.length === 0) continue;
      conn
        .prepare(`UPDATE ${table} SET allowed_models = ? WHERE id = ?`)
        .run(JSON.stringify(next), row.id);
      rewritten += 1;
    }
  }
  return rewritten;
}

export function rowToUser(row: Record<string, unknown>): User {
  return UserSchema.parse({
    id: row.id,
    username: row.username,
    passwordHash: row.password_hash,
    role: row.role,
    displayName: row.display_name,
    timezone: row.timezone ?? undefined,
    realtimeModel:
      typeof row.realtime_model === "string" && row.realtime_model.trim()
        ? row.realtime_model.trim()
        : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at ?? null,
    quotaType: row.quota_type,
    quotaLimit: row.quota_limit,
    quotaUsed: row.quota_used,
    maxActiveKeys: row.max_active_keys,
    allowedModels: parseNullableStringArray(String(row.allowed_models ?? "null")),
    allowedSearchProviders: parseNullableStringArray(
      String(row.allowed_search_providers ?? "null"),
    ),
    // Plans are the one scope with no "unrestricted": `[]` already means
    // "no plan may be keyed", and the column never stores the JSON `null`.
    allowedPlans: parseJson<string[]>(String(row.allowed_plans ?? "[]"), []),
    groupId: row.group_id ? String(row.group_id) : null,
  });
}

export function rowToUserGroup(row: Record<string, unknown>): UserGroup {
  return UserGroupSchema.parse({
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    allowedModels: parseNullableStringArray(String(row.allowed_models ?? "null")),
    allowedSearchProviders: parseNullableStringArray(
      String(row.allowed_search_providers ?? "null"),
    ),
    allowedPlans: parseJson<string[]>(String(row.allowed_plans ?? "[]"), []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export function rowToApiKey(row: Record<string, unknown>): ApiKey {
  return ApiKeySchema.parse({
    id: row.id,
    userId: row.user_id,
    label: row.label,
    expiresAt: row.expires_at ?? null,
    forceDisabled: fromDbBool(row.force_disabled),
    enabled: fromDbBool(row.enabled),
    allowedModels: parseJson<string[]>(String(row.allowed_models ?? "[]"), []),
    planId: row.plan_id ? String(row.plan_id) : null,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at ?? null,
  });
}

export function rowToProvider(row: Record<string, unknown>): Provider {
  const surfaceRoutes = parseJson<string[]>(String(row.surface_routes ?? "[]"), []);
  const upstreamDialects = parseJson<string[]>(String(row.upstream_dialects ?? "[]"), []);
  const textSpecs = (() => {
    const list = parseJson<string[]>(String(row.text_specs ?? "[]"), []);
    if (list.length) return list;
    const legacy = row.text_spec;
    return typeof legacy === "string" && legacy ? [legacy] : [];
  })();
  return ProviderSchema.parse({
    id: row.id,
    name: row.name,
    kind: row.kind,
    baseUrl: row.base_url ?? null,
    encryptedApiKey: row.encrypted_api_key,
    modelMapping: parseJson<Record<string, string>>(String(row.model_mapping ?? "{}"), {}),
    modelConfigs: parseJson(String(row.model_configs ?? "{}"), {}),
    enabled: fromDbBool(row.enabled),
    priority: row.priority,
    headers: parseJson<Record<string, string>>(String(row.headers ?? "{}"), {}),
    anthropicBaseUrl: row.anthropic_base_url ?? null,
    realtimeUrl:
      typeof row.realtime_url === "string" && row.realtime_url.trim()
        ? row.realtime_url.trim()
        : null,
    surfaceRoutes,
    protocolMode: normalizeProtocolMode(row.protocol_mode, {
      hasRoutes: surfaceRoutes.length > 0,
      upstreamDialects,
    }),
    upstreamDialects,
    textSpecs,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export function rowToUsageLog(row: Record<string, unknown>): UsageLog {
  return UsageLogSchema.parse({
    id: row.id,
    apiKeyId: row.api_key_id,
    userId: row.user_id,
    providerId: row.provider_id,
    model: row.model,
    upstreamModel: row.upstream_model,
    promptTokens: row.prompt_tokens,
    completionTokens: row.completion_tokens,
    totalTokens: row.total_tokens,
    creditsUsed: row.credits_used,
    // `images` and `capability` are optional on the entity: absent for chat
    // calls, so a NULL column must stay `undefined` rather than becoming 0.
    ...(row.images === null || row.images === undefined ? {} : { images: row.images }),
    ...(row.capability === null || row.capability === undefined
      ? {}
      : { capability: row.capability }),
    status: row.status,
    errorMessage: row.error_message ?? null,
    // Absent, not 0: a row from a vendor that reports no cache is not a row
    // that hit 0% of its cache.
    ...(typeof row.cached_prompt_tokens === "number"
      ? { cachedPromptTokens: row.cached_prompt_tokens }
      : {}),
    ...(typeof row.cache_write_tokens === "number"
      ? { cacheWriteTokens: row.cache_write_tokens }
      : {}),
    billingMode: row.billing_mode ?? undefined,
    createdAt: row.created_at,
  });
}

export function rowToMediaProvider(row: Record<string, unknown>): MediaProvider {
  return {
    id: String(row.id),
    name: String(row.name),
    baseUrl: String(row.base_url),
    encryptedApiKey: String(row.encrypted_api_key),
    enabled: fromDbBool(row.enabled),
    priority: Number(row.priority ?? 0),
    mode: normalizeMediaProviderMode(row.mode),
    presetId: typeof row.preset_id === "string" ? row.preset_id : "",
    passthroughPaths: Array.isArray(parseJson(String(row.passthrough_paths ?? "[]"), []))
      ? (parseJson(String(row.passthrough_paths ?? "[]"), []) as string[])
      : [],
    models: parseJson(String(row.models ?? "{}"), {}),
    specs: parseJson(String(row.specs ?? "[]"), []),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  } as MediaProvider;
}

/**
 * The upstream table stored on a plan row.
 *
 * `db/plans.ts` validates and serialises this, so anything malformed here came
 * from an older release or a hand-edited database: an entry without a base URL
 * is dropped rather than forwarded to nowhere, and a list that ends up empty
 * degrades to the row's own `base_url` — an upgrade must not make a plan that
 * was serving stop matching every host.
 */
function planUpstreams(raw: unknown, baseUrl: string, probePath: string): PlanUpstream[] {
  const parsed = parseJson<unknown>(String(raw ?? "[]"), []);
  const rows: unknown[] = Array.isArray(parsed) ? parsed : [];
  const upstreams: PlanUpstream[] = [];
  for (const [index, item] of rows.entries()) {
    if (typeof item !== "object" || item === null) continue;
    const u = item as Record<string, unknown>;
    const url = typeof u.baseUrl === "string" ? u.baseUrl.trim() : "";
    if (!url) continue;
    upstreams.push({
      id: typeof u.id === "string" && u.id ? u.id : `upstream-${index}`,
      host: normalizeHost(typeof u.host === "string" ? u.host : ""),
      baseUrl: url,
      ...(typeof u.probePath === "string" && u.probePath ? { probePath: u.probePath } : {}),
    });
  }
  return upstreams.length > 0 ? upstreams : [{ id: "default", host: "", baseUrl, probePath }];
}

/**
 * The `(provider, model)` pool stored on a local plan row.
 *
 * Unlike `planUpstreams` there is no sensible single-entry fallback — a pool
 * with no usable entry has nowhere to send anything — so bad rows degrade to an
 * empty pool and the local-plan entry point answers `plan_unavailable` rather
 * than picking an arbitrary provider. Entries are kept per `(provider, model)`,
 * not per model: the same client model served by two providers is two entries.
 */
function planPool(raw: unknown): PlanPoolEntry[] {
  const parsed = parseJson<unknown>(String(raw ?? "[]"), []);
  const rows: unknown[] = Array.isArray(parsed) ? parsed : [];
  const pool: PlanPoolEntry[] = [];
  for (const [index, item] of rows.entries()) {
    if (typeof item !== "object" || item === null) continue;
    const e = item as Record<string, unknown>;
    const providerId = typeof e.providerId === "string" ? e.providerId.trim() : "";
    const model = typeof e.model === "string" ? e.model.trim() : "";
    if (!providerId || !model) continue;
    const weight = Number(e.weight);
    const parameters = planParameters(e.parameters);
    pool.push({
      id: typeof e.id === "string" && e.id ? e.id : `pool-${index}`,
      providerId,
      model,
      weight: Number.isFinite(weight) && weight > 0 ? weight : 0,
      ...(Object.keys(parameters).length > 0 ? { parameters } : {}),
    });
  }
  return pool;
}

/** The forced request parameters stored on a local plan row. */
function planParameters(raw: unknown): Record<string, unknown> {
  // The legacy plan-level column is JSON text; a pool entry's own value is
  // already an object because the pool column was parsed as a whole.
  if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  const parsed = parseJson<unknown>(String(raw ?? "{}"), {});
  return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

export function rowToPlan(row: Record<string, unknown>): Plan {
  const baseUrl = String(row.base_url);
  const probePath =
    typeof row.probe_path === "string" && row.probe_path
      ? row.probe_path
      : "/v1/token_plan/remains";
  const kind = (typeof row.kind === "string" && row.kind ? row.kind : "custom") as Plan["kind"];
  const local = kind === "local";
  const pool = planPool(row.pool);
  if (local) {
    // Rows written while parameters were a single plan-wide object: spread
    // that value onto entries that carry none of their own, so the admin sees
    // the effective configuration per model and the next save persists it
    // there instead of dropping it.
    const legacy = planParameters(row.parameters);
    if (Object.keys(legacy).length > 0) {
      for (const entry of pool) {
        if (!entry.parameters || Object.keys(entry.parameters).length === 0) {
          entry.parameters = { ...legacy };
        }
      }
    }
  }
  return {
    id: String(row.id),
    name: String(row.name),
    kind,
    baseUrl,
    encryptedApiKey: String(row.encrypted_api_key),
    enabled: fromDbBool(row.enabled),
    priority: Number(row.priority ?? 0),
    probePath,
    // `planUpstreams` synthesises a catch-all row for an empty table, which is
    // right for a pre-`upstreams` passthrough row and wrong for a local plan:
    // that plan has no address at all, and a fabricated one would make it look
    // like it could forward verbatim.
    upstreams: local ? [] : planUpstreams(row.upstreams, baseUrl, probePath),
    localModel: typeof row.local_model === "string" ? row.local_model : "",
    pool,
    ...(local ? { localType: localPlanTypeOf(row.local_type) } : {}),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

// ---------------------------------------------------------------------------
// Small query helpers
// ---------------------------------------------------------------------------

/** `SELECT` returning at most one row, already parsed. */
export function getOne<T>(
  sql: string,
  params: readonly unknown[] = [],
  map: (row: Record<string, unknown>) => T = (r) => r as T,
): T | null {
  const row = getDb().prepare(sql).get(...(params as never[]));
  return row ? map(row as Record<string, unknown>) : null;
}

/** `SELECT` returning every row, already parsed. */
export function getAll<T>(
  sql: string,
  params: readonly unknown[] = [],
  map: (row: Record<string, unknown>) => T = (r) => r as T,
): T[] {
  return getDb()
    .prepare(sql)
    .all(...(params as never[]))
    .map((r) => map(r as Record<string, unknown>));
}

/**
 * True when SQLite rejected a write because a UNIQUE index was violated.
 *
 * `node:sqlite` surfaces constraint failures as a plain Error whose message
 * carries the constraint name, so the check is on the message rather than on a
 * typed error code. Used to turn a raw driver error back into the domain error
 * callers already handle — usernames and group names each have one.
 */
export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/i.test(err.message);
}

/** Number of rows an `UPDATE`/`DELETE` touched. */
export function run(sql: string, params: readonly unknown[] = []): number {
  const result = getDb().prepare(sql).run(...(params as never[]));
  return Number(result.changes ?? 0);
}
