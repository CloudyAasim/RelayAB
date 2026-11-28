/**
 * src/lib/db/usage.ts
 *
 * Per-request usage logs and aggregate statistics.
 *
 * Schema:
 *   TABLE usage_logs       → one row per request
 *   TABLE usage_totals     → running per-key counters
 *
 * This is where SQLite pays for itself. The Redis version had to SCAN the key
 * space, hydrate every log hash in pipelined batches, and sum the fields in
 * JavaScript — and it still kept a separate running-counter hash so the common
 * "all-time totals" read stayed O(1). A date-ranged aggregate had no such
 * shortcut and fell back to the full scan.
 *
 * Here both paths are single queries: `SUM(...) ... GROUP BY` for the ranged
 * case, and the `usage_totals` row for the all-time case. The counters stay
 * because the proxy reads them on every request; they are written in the same
 * transaction as the log, so they cannot drift.
 */
import { UsageLogSchema, type UsageLog, type QuotaType } from "./types";
import { getAll, getDb, getOne, rowToUsageLog, run, withTransaction } from "./sqlite";
import { generateId } from "../crypto/hashing";

/**
 * Max number of log entries kept per API key (older ones trimmed).
 *
 * Retained as a cap on the per-key log history. It used to be enforced with
 * LTRIM on a LIST; now it is a DELETE of everything past the newest N rows.
 */
export const MAX_LOGS_PER_KEY = 1000;

/**
 * The UTC hour an instant falls in, as `YYYY-MM-DDTHH`.
 *
 * UTC because that is the only bucket that does not change meaning when a reader
 * in another display zone looks at the same traffic, and because this app's two
 * zones — UTC+0 and UTC+8 — are both whole hours, so a reader's local hour is
 * always exactly one of these. A half-hour zone would split them, and this
 * function would be the place that had to change.
 */
export function utcHourOf(iso: string): string {
  return iso.slice(0, 13);
}

/**
 * The UTC day an instant falls in, as `YYYY-MM-DD`.
 *
 * Same reasoning as `utcHourOf`, one level coarser: this is the bucket string a
 * rolled-up day uses.
 */
export function utcDayOf(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * How long hourly buckets are kept at hourly resolution before being merged into
 * day buckets.
 *
 * Nothing is discarded by the merge — the counters are summed into the day row
 * before the hour rows go away — so this is a resolution horizon, not a
 * retention window. It only decides how fine-grained very old traffic stays.
 *
 * 100 rather than 90 because the longest preset (90d) is built from **local**
 * midnights, which in UTC+8 land on `…T16:00Z`: the lower bound of the 90d
 * window is `2026-08-30T16`, and a day bucket on that boundary would compare
 * `'2026-08-30' < '2026-08-30T16'` and fall outside its own range. The margin
 * keeps every preset strictly inside the hourly region, so presets read exactly
 * what they read before; only windows older than the margin see day rows.
 */
export const ROLLUP_HORIZON_DAYS = 100;

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export interface RecordUsageInput {
  apiKeyId: string;
  userId: string;
  providerId: string;
  model: string;
  upstreamModel: string;
  promptTokens: number;
  completionTokens: number;
  /** 积分 consumed by this request, in integer 0.001-积分 units. */
  creditsUsed: number;
  /** Media items produced (images/videos/…); 0 for chat calls. */
  images?: number;
  /** Media capability that produced this row, when applicable. */
  capability?: string;
  status: "success" | "error";
  errorMessage?: string | null;
  /**
   * How the token counts were obtained. Defaults to "usage" for non-streaming
   * callers; streaming proxies set "estimated" when the upstream never sent
   * a usage frame.
   */
  billingMode?: "usage" | "estimated";
  /**
   * Input tokens the upstream served from, and wrote into, its own cache.
   *
   * Omitted rather than zeroed when the upstream reported no cache at
   * all: a row claiming "0 cached" and a row saying "this vendor has no
   * caching" are different facts, and only the second is a claim about the
   * provider that would need changing when they add it.
   */
  cachedPromptTokens?: number;
  cacheWriteTokens?: number;
}

// ---------------------------------------------------------------------------
// Write
// ---------------------------------------------------------------------------

export async function recordUsage(input: RecordUsageInput): Promise<UsageLog> {
  const id = generateId();
  const now = new Date().toISOString();
  const totalTokens = input.promptTokens + input.completionTokens;

  const log: UsageLog = UsageLogSchema.parse({
    id,
    apiKeyId: input.apiKeyId,
    userId: input.userId,
    providerId: input.providerId,
    model: input.model,
    upstreamModel: input.upstreamModel,
    promptTokens: input.promptTokens,
    completionTokens: input.completionTokens,
    totalTokens,
    creditsUsed: input.creditsUsed,
    ...(input.cachedPromptTokens !== undefined
      ? { cachedPromptTokens: input.cachedPromptTokens }
      : {}),
    ...(input.cacheWriteTokens !== undefined
      ? { cacheWriteTokens: input.cacheWriteTokens }
      : {}),
    images: input.images ?? 0,
    capability: input.capability,
    status: input.status,
    errorMessage: input.errorMessage ?? null,
    billingMode: input.billingMode ?? "usage",
    createdAt: now,
  });

  // The log, the running counters and the trim are one unit of work: a
  // crash must not leave a billed request unrecorded, or a counter that
  // disagrees with the log it summarises.
  await withTransaction(() => {
    run(
      `INSERT INTO usage_logs
         (id, api_key_id, user_id, provider_id, model, upstream_model,
          prompt_tokens, completion_tokens, total_tokens, credits_used,
          cached_prompt_tokens, cache_write_tokens,
          images, capability, status, error_message, billing_mode, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        log.id,
        log.apiKeyId,
        log.userId,
        log.providerId,
        log.model,
        log.upstreamModel,
        log.promptTokens,
        log.completionTokens,
        log.totalTokens,
        log.creditsUsed,
        log.cachedPromptTokens ?? null,
        log.cacheWriteTokens ?? null,
        log.images ?? 0,
        log.capability ?? null,
        log.status,
        log.errorMessage ?? null,
        log.billingMode ?? "usage",
        log.createdAt,
      ],
    );

    // Only successful calls count toward totals, matching aggregate().
    if (log.status === "success") {
      // Cache columns move with the request rather than being folded in
      // afterwards: the rate needs the denominator over *reporting* requests,
      // and a running total cannot be recovered once the silent requests have
      // been averaged into it. `?` for the three cache figures and
      // `excluded.x` for the upsert keeps both halves of the ON CONFLICT on the
      // new columns — a column that is inserted but not incremented would read
      // as a real number and be permanently zero.
      run(
        `INSERT INTO usage_totals
           (api_key_id, prompt_tokens, completion_tokens, total_tokens, credits_used, images, requests,
            cached_prompt_tokens, cache_reported_prompt_tokens, cache_reported_requests)
         VALUES (?,?,?,?,?,?,1,?,?,?)
         ON CONFLICT(api_key_id) DO UPDATE SET
           prompt_tokens     = prompt_tokens + excluded.prompt_tokens,
           completion_tokens = completion_tokens + excluded.completion_tokens,
           total_tokens      = total_tokens + excluded.total_tokens,
           credits_used      = credits_used + excluded.credits_used,
           images            = images + excluded.images,
           requests          = requests + 1,
           cached_prompt_tokens = cached_prompt_tokens + excluded.cached_prompt_tokens,
           cache_reported_prompt_tokens =
             cache_reported_prompt_tokens + excluded.cache_reported_prompt_tokens,
           cache_reported_requests =
             cache_reported_requests + excluded.cache_reported_requests`,
        [
          log.apiKeyId,
          log.promptTokens,
          log.completionTokens,
          log.totalTokens,
          log.creditsUsed,
          log.images ?? 0,
          log.cachedPromptTokens ?? 0,
          log.cachedPromptTokens === undefined ? 0 : log.promptTokens,
          log.cachedPromptTokens === undefined ? 0 : 1,
        ],
      );

      // The same figures into the hour they happened in. This is what makes a
      // range report independent of how many rows are retained, so it is written
      // with the same care as the counters above — the `ON CONFLICT` half
      // included, since a bucket column that is inserted but not accumulated
      // reads as a real zero forever.
      run(
        `INSERT INTO usage_buckets
           (api_key_id, provider_id, model, bucket, user_id,
            prompt_tokens, completion_tokens, total_tokens, credits_used, images, requests,
            cached_prompt_tokens, cache_reported_prompt_tokens, cache_reported_requests)
         VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?,?)
         ON CONFLICT(api_key_id, provider_id, model, bucket) DO UPDATE SET
           prompt_tokens     = prompt_tokens + excluded.prompt_tokens,
           completion_tokens = completion_tokens + excluded.completion_tokens,
           total_tokens      = total_tokens + excluded.total_tokens,
           credits_used      = credits_used + excluded.credits_used,
           images            = images + excluded.images,
           requests          = requests + 1,
           cached_prompt_tokens = cached_prompt_tokens + excluded.cached_prompt_tokens,
           cache_reported_prompt_tokens =
             cache_reported_prompt_tokens + excluded.cache_reported_prompt_tokens,
           cache_reported_requests =
             cache_reported_requests + excluded.cache_reported_requests`,
        [
          log.apiKeyId,
          log.providerId,
          log.model,
          utcHourOf(log.createdAt),
          log.userId,
          log.promptTokens,
          log.completionTokens,
          log.totalTokens,
          log.creditsUsed,
          log.images ?? 0,
          log.cachedPromptTokens ?? 0,
          log.cachedPromptTokens === undefined ? 0 : log.promptTokens,
          log.cachedPromptTokens === undefined ? 0 : 1,
        ],
      );
    }

    // Trim oldest rows beyond the cap. The subquery keeps the newest N by
    // created_at (id breaks ties for rows logged in the same millisecond).
    run(
      `DELETE FROM usage_logs WHERE api_key_id = ? AND id NOT IN (
         SELECT id FROM usage_logs WHERE api_key_id = ?
         ORDER BY created_at DESC, id DESC LIMIT ?
       )`,
      [log.apiKeyId, log.apiKeyId, MAX_LOGS_PER_KEY],
    );
  });

  return log;
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

/** Recent N logs for a key (most recent first). */
export async function listUsageByKey(
  apiKeyId: string,
  opts: { limit?: number } = {},
): Promise<UsageLog[]> {
  const limit = Math.max(1, Math.min(opts.limit ?? 50, MAX_LOGS_PER_KEY));
  return getAll(
    "SELECT * FROM usage_logs WHERE api_key_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
    [apiKeyId, limit],
    rowToUsageLog,
  );
}

/**
 * Logs for a key that fall at or after `fromIso`, read newest-first.
 *
 * The Redis version paged through a LIST and stopped once a page's oldest row
 * predated the window. That is a server-side comparison here, so the whole
 * range filter is a single indexed query.
 *
 * With no `fromIso` this is equivalent to `listUsageByKey(..., { limit: max })`.
 */
export async function listUsageWithin(
  apiKeyId: string,
  opts: { fromIso?: string; max?: number } = {},
): Promise<UsageLog[]> {
  const max = Math.max(1, Math.min(opts.max ?? MAX_LOGS_PER_KEY, MAX_LOGS_PER_KEY));
  if (!opts.fromIso) return listUsageByKey(apiKeyId, { limit: max });

  return getAll(
    `SELECT * FROM usage_logs
      WHERE api_key_id = ? AND created_at >= ?
      ORDER BY created_at DESC, id DESC LIMIT ?`,
    [apiKeyId, opts.fromIso, max],
    rowToUsageLog,
  );
}

/**
 * One pre-aggregated hour of one key's traffic.
 *
 * Carries the group dimensions as data rather than as a type-level union,
 * because every reader — summary, series, and each of the four breakdowns —
 * needs all of them and no reader needs only one.
 */
export interface UsageBucketRow {
  apiKeyId: string;
  userId: string;
  providerId: string;
  model: string;
  /**
   * UTC hour `YYYY-MM-DDTHH`, or UTC day `YYYY-MM-DD` once the hour has been
   * rolled up. The length is the granularity: 13 is an hour, 10 is a day.
   */
  bucket: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  creditsUsed: number;
  images: number;
  requests: number;
  cachedPromptTokens: number;
  cacheReportedPromptTokens: number;
  cacheReportedRequests: number;
}

function rowToUsageBucket(row: Record<string, unknown>): UsageBucketRow {
  return {
    apiKeyId: String(row.api_key_id),
    userId: String(row.user_id),
    providerId: String(row.provider_id),
    model: String(row.model),
    bucket: String(row.bucket),
    promptTokens: num(row.prompt_tokens),
    completionTokens: num(row.completion_tokens),
    totalTokens: num(row.total_tokens),
    creditsUsed: num(row.credits_used),
    images: num(row.images),
    requests: num(row.requests),
    cachedPromptTokens: num(row.cached_prompt_tokens),
    cacheReportedPromptTokens: num(row.cache_reported_prompt_tokens),
    cacheReportedRequests: num(row.cache_reported_requests),
  };
}

let bucketsPrepared = false;

/**
 * Backfill the buckets from the retained rows. Once per process.
 *
 * This used to also delete: every bucket at or after the oldest retained log row
 * was dropped first, and everything older than 400 days after that. Both were
 * losses the deployment could not recover from. The buckets are the complete
 * record — the log rows behind them are capped per key — so a cold start that
 * pruned them erased history the reports then could not show, and the lifetime
 * totals directly above the chart kept the right number. The hourly bucket is
 * already the compaction: a day of a key's traffic is a handful of rows instead
 * of thousands of requests, which is what keeps this affordable to retain.
 *
 * The backfill is idempotent without deleting anything, because `INSERT OR
 * IGNORE` leaves an existing bucket alone and an absent one is filled from the
 * rows still retained. A restart can therefore neither double-count nor take
 * away what it had already banked.
 *
 * Then the aged hours are merged into days. Order matters: the rebuild can only
 * describe the hours its retained rows still cover, so it runs first and the
 * merge second — a merge before a rebuild would leave nothing for the older
 * days to be filled from.
 *
 * Lives here rather than in `getDb` because this module imports the database and
 * not the other way round.
 */
export function prepareUsageBuckets(): void {
  if (bucketsPrepared) return;
  // Claim it first: a report running twice at once on a cold process would
  // otherwise run the backfill twice.
  bucketsPrepared = true;
  try {
    rebuildUsageBuckets();
    rollupUsageBuckets();
  } catch (err) {
    bucketsPrepared = false;
    throw err;
  }
}

/** Test-only: forget that preparation ran, so the next call does it again. */
export function __resetBucketPreparationForTest(): void {
  bucketsPrepared = false;
}

/**
 * Buckets for these keys inside a window, at whatever resolution each one is
 * stored at.
 *
 * With no `fromIso` this is every retained bucket — the "all time" range, which
 * no longer has to read the capped log rows at all. Summing hours and days
 * together is exact because every reader below only adds them up.
 */
export async function listUsageBuckets(
  apiKeyIds: readonly string[],
  opts: { fromIso?: string; toIso?: string } = {},
): Promise<UsageBucketRow[]> {
  if (apiKeyIds.length === 0) return [];
  prepareUsageBuckets();

  const CHUNK = 500;
  const rows: UsageBucketRow[] = [];
  for (let i = 0; i < apiKeyIds.length; i += CHUNK) {
    const slice = apiKeyIds.slice(i, i + CHUNK);
    const marks = slice.map(() => "?").join(",");
    // Two granularities share one column, so each bound is answered per row: an
    // hour is compared with the hour it falls in, a day with the day it covers.
    //
    // A day is kept when it *overlaps* the window, not when it sits inside it.
    // The windows are built from local midnights, and in UTC+8 the 3rd starts at
    // `02T16:00Z` — so the day row holding that traffic (`02`) starts before the
    // window does. Testing containment would drop it and silently lose the
    // boundary day; testing overlap can, at worst, include the hours of that day
    // that fell outside the window. Overcounting an edge by hours is recoverable
    // by looking; losing a day is not.
    const lastIso = opts.toIso
      ? new Date(Date.parse(opts.toIso) - 1).toISOString()
      : undefined;
    const where: string[] = [`api_key_id IN (${marks})`];
    const params: unknown[] = [...slice];
    if (opts.fromIso) {
      where.push("(CASE WHEN length(bucket) = 13 THEN bucket >= ? ELSE bucket >= ? END)");
      params.push(utcHourOf(opts.fromIso), utcDayOf(opts.fromIso));
    }
    if (lastIso) {
      where.push("(CASE WHEN length(bucket) = 13 THEN bucket < ? ELSE bucket <= ? END)");
      params.push(utcHourOf(opts.toIso as string), utcDayOf(lastIso));
    }
    rows.push(
      ...getAll(
        `SELECT * FROM usage_buckets WHERE ${where.join(" AND ")} ORDER BY bucket ASC`,
        params,
        rowToUsageBucket,
      ),
    );
  }
  return rows;
}

/**
 * Fill in the hourly buckets that the retained rows can still describe.
 *
 * `INSERT OR IGNORE`, not delete-then-insert. SQLite makes one statement
 * atomic, so there is no half-applied window; and the buckets already stored are
 * the kept record, which the rows are not — deleting them to re-derive them from
 * a capped log is how the history got lost in the first place.
 *
 * The grouping has no `user_id` because the primary key has none: it is
 * functionally dependent on `api_key_id` (a key has exactly one owner, as the
 * schema comment says), so grouping by it would only split one hour of one key
 * across rows that collide on the same key. `MAX(user_id)` satisfies the NOT NULL
 * column when the retained rows disagree.
 *
 * `NOT EXISTS` skips an hour whose UTC day has already been merged. Those hour
 * rows were deleted after their counters went into the day row, so re-deriving
 * them from the rows that outlived them would count the same traffic twice —
 * once in the day, once in the hour. A day row is the proof that an hour below
 * it is already accounted for.
 */
export function rebuildUsageBuckets(): void {
  run(
    `INSERT OR IGNORE INTO usage_buckets
       (api_key_id, provider_id, model, bucket, user_id,
        prompt_tokens, completion_tokens, total_tokens, credits_used, images, requests,
        cached_prompt_tokens, cache_reported_prompt_tokens, cache_reported_requests)
     SELECT
       l.api_key_id, l.provider_id, l.model, substr(l.created_at, 1, 13), MAX(l.user_id),
       SUM(l.prompt_tokens), SUM(l.completion_tokens), SUM(l.total_tokens),
       SUM(l.credits_used), SUM(COALESCE(l.images, 0)), COUNT(*),
       SUM(COALESCE(l.cached_prompt_tokens, 0)),
       SUM(CASE WHEN l.cached_prompt_tokens IS NOT NULL THEN l.prompt_tokens ELSE 0 END),
       COUNT(l.cached_prompt_tokens)
     FROM usage_logs l
     WHERE l.status = 'success'
       AND NOT EXISTS (
         SELECT 1 FROM usage_buckets b
          WHERE b.api_key_id = l.api_key_id
            AND b.provider_id = l.provider_id
            AND b.model = l.model
            AND b.bucket = substr(l.created_at, 1, 10)
       )
     GROUP BY l.api_key_id, l.provider_id, l.model, substr(l.created_at, 1, 13)`,
  );
}

/**
 * Merge hourly buckets older than `ROLLUP_HORIZON_DAYS` into their UTC day.
 *
 * Nothing is thrown away: every counter on the hour rows is summed into the day
 * row first, and only the source hours that were just summed are removed. The
 * total across the table is the same before and after — only the resolution of
 * old traffic changes, which is what lets the history be kept indefinitely
 * instead of being deleted to stay affordable.
 *
 * One transaction, and idempotent in both directions: a crash before `COMMIT`
 * leaves the hours in place, and running it twice finds nothing left to merge.
 *
 * `BEGIN IMMEDIATE` rather than `withTransaction`, because that helper is async
 * and this runs inside the synchronous one-shot `prepareUsageBuckets` chain.
 */
export function rollupUsageBuckets(nowMs: number = Date.now()): void {
  const cutoff = utcDayOf(
    new Date(nowMs - ROLLUP_HORIZON_DAYS * 86_400_000).toISOString(),
  );
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    run(
      `INSERT INTO usage_buckets
         (api_key_id, provider_id, model, bucket, user_id,
          prompt_tokens, completion_tokens, total_tokens, credits_used, images, requests,
          cached_prompt_tokens, cache_reported_prompt_tokens, cache_reported_requests)
       SELECT
         api_key_id, provider_id, model, substr(bucket, 1, 10), MAX(user_id),
         SUM(prompt_tokens), SUM(completion_tokens), SUM(total_tokens),
         SUM(credits_used), SUM(images), SUM(requests),
         SUM(cached_prompt_tokens), SUM(cache_reported_prompt_tokens),
         SUM(cache_reported_requests)
       FROM usage_buckets
       WHERE length(bucket) = 13 AND substr(bucket, 1, 10) < ?
       GROUP BY api_key_id, provider_id, model, substr(bucket, 1, 10)
       ON CONFLICT(api_key_id, provider_id, model, bucket) DO UPDATE SET
         prompt_tokens                 = usage_buckets.prompt_tokens + excluded.prompt_tokens,
         completion_tokens             = usage_buckets.completion_tokens + excluded.completion_tokens,
         total_tokens                  = usage_buckets.total_tokens + excluded.total_tokens,
         credits_used                  = usage_buckets.credits_used + excluded.credits_used,
         images                        = usage_buckets.images + excluded.images,
         requests                      = usage_buckets.requests + excluded.requests,
         cached_prompt_tokens          = usage_buckets.cached_prompt_tokens + excluded.cached_prompt_tokens,
         cache_reported_prompt_tokens  = usage_buckets.cache_reported_prompt_tokens + excluded.cache_reported_prompt_tokens,
         cache_reported_requests       = usage_buckets.cache_reported_requests + excluded.cache_reported_requests`,
      [cutoff],
    );
    // Only the hours whose values are now in a day row:
    run("DELETE FROM usage_buckets WHERE length(bucket) = 13 AND substr(bucket, 1, 10) < ?", [
      cutoff,
    ]);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/**
 * Most recent usage rows across several keys, newest first.
 *
 * One query for the whole set. The Redis version fanned out with a bounded
 * concurrency pool and merge-sorted the per-key pages in JavaScript.
 */
export async function listRecentUsage(
  apiKeyIds: readonly string[],
  opts: { limit?: number } = {},
): Promise<UsageLog[]> {
  const limit = Math.max(1, Math.min(opts.limit ?? 20, 200));
  if (apiKeyIds.length === 0) return [];

  // Chunked to stay under SQLite's bound-parameter limit (999 by default) on
  // a user with a lot of keys.
  const rows: UsageLog[] = [];
  const CHUNK = 500;
  for (let i = 0; i < apiKeyIds.length; i += CHUNK) {
    const slice = apiKeyIds.slice(i, i + CHUNK);
    const placeholders = slice.map(() => "?").join(",");
    rows.push(
      ...getAll(
        `SELECT * FROM usage_logs WHERE api_key_id IN (${placeholders})
         ORDER BY created_at DESC, id DESC LIMIT ?`,
        [...slice, limit],
        rowToUsageLog,
      ),
    );
  }

  return rows
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// Aggregate
// ---------------------------------------------------------------------------

/**
 * Aggregate totals for many keys at once.
 *
 * Reads the running counters in one query. Keys with no counter row (never
 * used, or predating it) are backfilled from their logs so the next load is a
 * single read again — the same self-healing behaviour as the Redis version.
 */
export async function aggregateByKeyMany(
  apiKeyIds: readonly string[],
): Promise<UsageAggregate[]> {
  if (apiKeyIds.length === 0) return [];

  const totals = readKeyTotalsMany(apiKeyIds);
  const out = new Array<UsageAggregate>(apiKeyIds.length);
  const missing: number[] = [];
  totals.forEach((totalsForKey, index) => {
    if (totalsForKey) out[index] = totalsForKey;
    else missing.push(index);
  });

  if (missing.length > 0) {
    const filled = await Promise.all(missing.map((index) => aggregateByKey(apiKeyIds[index])));
    missing.forEach((index, n) => {
      out[index] = filled[n];
    });
  }

  return out;
}

/**
 * Aggregate totals for a key, optionally filtered by date range.
 *
 * @param from  ISO lower bound (inclusive). Defaults to "epoch".
 * @param to    ISO upper bound (exclusive). Defaults to "now+1day".
 */
export async function aggregateByKey(
  apiKeyId: string,
  opts: { from?: string; to?: string } = {},
): Promise<UsageAggregate> {
  // All-time totals come from the running counter (one indexed row read).
  if (!opts.from && !opts.to) {
    const totals = readKeyTotals(apiKeyId);
    if (totals) return totals;
    // Never-used key, or one whose usage predates the counter. Aggregating its
    // logs is cheap here (a single indexed scan), so unlike the Redis version
    // there is no need to backfill the counter — the next call recomputes the
    // same answer from the same rows.
    return aggregateByKeyRange(apiKeyId, EPOCH, FAR_FUTURE);
  }
  return aggregateByKeyRange(
    apiKeyId,
    opts.from ?? EPOCH,
    opts.to ?? FAR_FUTURE,
  );
}

/**
 * Aggregate totals for a user (across all their keys). Requires the caller
 * to have already enumerated the user's keys.
 */
export async function aggregateByUser(
  apiKeyIds: string[],
  opts: { from?: string; to?: string } = {},
): Promise<UsageAggregate> {
  if (apiKeyIds.length === 0) {
    return {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      creditsUsed: 0,
      images: 0,
      requestCount: 0,
      cachedPromptTokens: 0,
      cacheReportedPromptTokens: 0,
      cacheReportedRequests: 0,

    };
  }

  // Unranged: sum the counters rather than re-reading every log.
  if (!opts.from && !opts.to) {
    const perKey = await aggregateByKeyMany(apiKeyIds);
    return perKey.reduce<UsageAggregate>(
      (acc, x) => ({
        promptTokens: acc.promptTokens + x.promptTokens,
        completionTokens: acc.completionTokens + x.completionTokens,
        totalTokens: acc.totalTokens + x.totalTokens,
        creditsUsed: acc.creditsUsed + x.creditsUsed,
        images: acc.images + x.images,
        requestCount: acc.requestCount + x.requestCount,
        cachedPromptTokens: acc.cachedPromptTokens + x.cachedPromptTokens,
        cacheReportedPromptTokens: acc.cacheReportedPromptTokens + x.cacheReportedPromptTokens,
        cacheReportedRequests: acc.cacheReportedRequests + x.cacheReportedRequests,

      }),
      { promptTokens: 0, completionTokens: 0, totalTokens: 0, creditsUsed: 0, images: 0, requestCount: 0, cachedPromptTokens: 0, cacheReportedPromptTokens: 0, cacheReportedRequests: 0 },
    );
  }

  const from = opts.from ?? EPOCH;
  const to = opts.to ?? FAR_FUTURE;

  // Ranged: one GROUP BY over all the user's keys. This replaces the Redis
  // version's fan-out-then-flatten-then-sum-in-JS.
  const CHUNK = 500;
  const acc: UsageAggregate = {
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    creditsUsed: 0,
    images: 0,
    requestCount: 0,
    cachedPromptTokens: 0,
    cacheReportedPromptTokens: 0,
    cacheReportedRequests: 0,

  };
  for (let i = 0; i < apiKeyIds.length; i += CHUNK) {
    const slice = apiKeyIds.slice(i, i + CHUNK);
    const placeholders = slice.map(() => "?").join(",");
    for (const row of getAll<RawAggregate>(
      `SELECT
         COALESCE(SUM(prompt_tokens), 0)     AS promptTokens,
         COALESCE(SUM(completion_tokens), 0) AS completionTokens,
         COALESCE(SUM(total_tokens), 0)      AS totalTokens,
         COALESCE(SUM(credits_used), 0)      AS creditsUsed,
         COALESCE(SUM(images), 0)           AS images,
         COUNT(*)                          AS requestCount,
         COALESCE(SUM(cached_prompt_tokens), 0)         AS cachedPromptTokens,
         COALESCE(SUM(CASE WHEN cached_prompt_tokens IS NOT NULL
                           THEN prompt_tokens ELSE 0 END), 0) AS cacheReportedPromptTokens,
         COUNT(cached_prompt_tokens)                    AS cacheReportedRequests
       FROM usage_logs
       WHERE status = 'success'
         AND created_at >= ? AND created_at < ?
         AND api_key_id IN (${placeholders})`,
      [from, to, ...slice],
      (r) => r as unknown as RawAggregate,
    )) {
      acc.promptTokens += num(row.promptTokens);
      acc.completionTokens += num(row.completionTokens);
      acc.totalTokens += num(row.totalTokens);
      acc.creditsUsed += num(row.creditsUsed);
      acc.images += num(row.images);
      acc.requestCount += num(row.requestCount);
    }
  }
  return acc;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface UsageAggregate {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** Total 积分 consumed, in integer 0.001-积分 units. */
  creditsUsed: number;
  /** Media items produced; 0 for chat-only traffic. */
  images: number;
  requestCount: number;
  /**
   * The cache figures the all-time view reports.
   *
   * Present because the all-time totals come from this table rather than from
   * the request rows, and without them that view could not produce a rate at
   * all — leaving 「未上报」 as its only answer, which claims something about the
   * vendor that the same deployment contradicts in every other view.
   */
  cachedPromptTokens: number;
  cacheReportedPromptTokens: number;
  cacheReportedRequests: number;
}

const EPOCH = "1970-01-01T00:00:00.000Z";
const FAR_FUTURE = "2999-12-31T23:59:59.999Z";

interface RawAggregate {
  promptTokens: unknown;
  completionTokens: unknown;
  totalTokens: unknown;
  creditsUsed: unknown;
  images: unknown;
  requestCount: unknown;
  cachedPromptTokens: unknown;
  cacheReportedPromptTokens: unknown;
  cacheReportedRequests: unknown;
}

function num(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Ranged aggregate for a single key, computed in SQL.
 *
 * Only successful rows count, matching the running counter and the Redis
 * version's `aggregateLogs`. The `created_at` range is a string comparison,
 * which is correct because timestamps are stored as ISO-8601 and ISO strings
 * sort chronologically.
 */
function aggregateByKeyRange(
  apiKeyId: string,
  from: string,
  to: string,
): UsageAggregate {
  const row = getOne<RawAggregate>(
    `SELECT
       COALESCE(SUM(prompt_tokens), 0)     AS promptTokens,
       COALESCE(SUM(completion_tokens), 0) AS completionTokens,
       COALESCE(SUM(total_tokens), 0)      AS totalTokens,
       COALESCE(SUM(credits_used), 0)      AS creditsUsed,
       COALESCE(SUM(images), 0)           AS images,
       COUNT(*)                          AS requestCount,
       COALESCE(SUM(cached_prompt_tokens), 0)         AS cachedPromptTokens,
       COALESCE(SUM(CASE WHEN cached_prompt_tokens IS NOT NULL
                         THEN prompt_tokens ELSE 0 END), 0) AS cacheReportedPromptTokens,
       COUNT(cached_prompt_tokens)                    AS cacheReportedRequests
     FROM usage_logs
     WHERE api_key_id = ? AND status = 'success'
       AND created_at >= ? AND created_at < ?`,
    [apiKeyId, from, to],
    (r) => r as unknown as RawAggregate,
  );
  if (!row) {
    return {
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      creditsUsed: 0,
      images: 0,
      requestCount: 0,
      cachedPromptTokens: 0,
      cacheReportedPromptTokens: 0,
      cacheReportedRequests: 0,

    };
  }
  return {
    promptTokens: num(row.promptTokens),
    completionTokens: num(row.completionTokens),
    totalTokens: num(row.totalTokens),
    creditsUsed: num(row.creditsUsed),
    images: num(row.images),
    requestCount: num(row.requestCount),
    cachedPromptTokens: num(row.cachedPromptTokens),
    cacheReportedPromptTokens: num(row.cacheReportedPromptTokens),
    cacheReportedRequests: num(row.cacheReportedRequests),
  };
}

/**
 * Read the running totals for a key. Returns null when the counter is absent
 * (a key that has never been used) so the caller can aggregate its logs.
 */
function readKeyTotals(apiKeyId: string): UsageAggregate | null {
  const row = getOne<Record<string, unknown>>(
    "SELECT * FROM usage_totals WHERE api_key_id = ?",
    [apiKeyId],
  );
  return row ? parseKeyTotals(row) : null;
}

/**
 * Read the running totals for many keys in one query.
 * Entries are `null` where the key has no counter yet.
 */
function readKeyTotalsMany(
  apiKeyIds: readonly string[],
): Array<UsageAggregate | null> {
  if (apiKeyIds.length === 0) return [];

  // Chunked to stay under SQLite's bound-parameter limit.
  const byId = new Map<string, UsageAggregate>();
  const CHUNK = 500;
  for (let i = 0; i < apiKeyIds.length; i += CHUNK) {
    const slice = apiKeyIds.slice(i, i + CHUNK);
    const placeholders = slice.map(() => "?").join(",");
    for (const row of getAll<Record<string, unknown>>(
      `SELECT * FROM usage_totals WHERE api_key_id IN (${placeholders})`,
      slice,
      (r) => r,
    )) {
      byId.set(String(row.api_key_id), parseKeyTotals(row)!);
    }
  }
  return apiKeyIds.map((id) => byId.get(id) ?? null);
}

function parseKeyTotals(row: Record<string, unknown>): UsageAggregate {
  return {
    promptTokens: num(row.prompt_tokens),
    completionTokens: num(row.completion_tokens),
    totalTokens: num(row.total_tokens),
    creditsUsed: num(row.credits_used),
    images: num(row.images),
    requestCount: num(row.requests),
    // `?? 0` rather than `num(...)`: a database written before these columns
    // exist returns null, and null here means "this deployment has not
    // accumulated a cache figure since the column appeared", which is the
    // unknown the rate reports — not a zero.
    cachedPromptTokens: num(row.cached_prompt_tokens),
    cacheReportedPromptTokens: num(row.cache_reported_prompt_tokens),
    cacheReportedRequests: num(row.cache_reported_requests),
  };
}

// ---------------------------------------------------------------------------
// Quota enforcement helper
// ---------------------------------------------------------------------------

/**
 * After a successful request, decide whether to update quotaUsed.
 * - quotaType=credits: creditsUsed is the delta (units match `quotaUsed`).
 * - quotaType=tokens: totalTokens is the delta.
 *
 * Returns 0 when delta is 0 (e.g. failed requests shouldn't consume quota).
 */
export function quotaDelta(args: {
  quotaType: QuotaType;
  creditsUsed: number;
  totalTokens: number;
}): number {
  return args.quotaType === "credits" ? args.creditsUsed : args.totalTokens;
}

// Referenced so bundlers that tree-shake per-export do not drop the
// connection module when only the helpers above are used.
void getDb;
