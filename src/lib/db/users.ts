/**
 * src/lib/db/users.ts
 *
 * Repository for `User` entities. A user is the human owner of one or
 * more API keys and may have role=admin or role=user.
 *
 * Schema (mirrors `docs/data-model.md` §1):
 *   TABLE users → one row per user, `username` carries a UNIQUE index.
 *
 * The secondary index that used to be a separate `relay:user:by-username:*`
 * STRING key is now the UNIQUE constraint on the `username` column, so the
 * conflict check and the insert are one statement and cannot race.
 */
import { hashPassword } from "../crypto/password";
import { generateId } from "../crypto/hashing";
import {
  UserSchema,
  DEFAULT_USER_ALLOCATION,
  DEFAULT_TIMEZONE,
  type User,
  type Timezone,
  type UserGroup,
} from "./types";
import { getAll, getDb, getOne, isUniqueViolation, rowToUser, run, withTransaction } from "./sqlite";
import { getDefaultGroup, getGroupById, GroupNotFoundError } from "./groups";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class UsernameConflictError extends Error {
  constructor(public readonly username: string) {
    super(`Username already exists: ${username}`);
    this.name = "UsernameConflictError";
  }
}

export class UserNotFoundError extends Error {
  constructor(public readonly userId: string) {
    super(`User not found: ${userId}`);
    this.name = "UserNotFoundError";
  }
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export interface CreateUserInput {
  username: string;
  password: string; // plaintext; repository will hash
  role?: "admin" | "user";
  displayName?: string;
  /** Per-user display timezone; defaults to Shanghai. */
  timezone?: Timezone;
  /**
   * Group whose access scope the account should copy.
   *
   * `undefined` means "no preference" and applies the deployment default;
   * `null` explicitly creates an ungrouped account; a string names a group.
   * When a group resolves, its three `allowed*` fields override the ones below.
   * Quota and the key cap are never taken from a group.
   */
  groupId?: string | null;
  /** Admin-controlled policy applied at creation. Defaults come from
   *  `DEFAULT_USER_ALLOCATION` if not supplied. */
  quotaType?: "credits" | "tokens";
  quotaLimit?: number;
  maxActiveKeys?: number;
  /** `null` = unrestricted; `[]` = no model may be called. */
  allowedModels?: string[] | null;
  /** The deployment's search services this account may use (see UserSchema). */
  allowedSearchProviders?: string[] | null;
  /** The subscription plans this account may reach (see UserSchema). */
  allowedPlans?: string[];
}

export interface UpdateUserInput {
  displayName?: string;
  /** Per-user display timezone (self-service). */
  timezone?: Timezone;
  role?: "admin" | "user";
  /** Move the account to this group, or to none with null. */
  groupId?: string | null;
  // Admin-controlled policy (see UserSchema).
  quotaType?: "credits" | "tokens";
  quotaLimit?: number;
  /** Admin can also top up / reset consumption. Never settable by the user. */
  quotaUsed?: number;
  maxActiveKeys?: number;
  // Access scope only: while the account is in a group these three are
  // ignored, because the group is the only place they are edited then. Quota
  // and the key cap above stay editable per account even when grouped.
  // `null` means unrestricted for the two fields that support it.
  allowedModels?: string[] | null;
  allowedSearchProviders?: string[] | null;
  allowedPlans?: string[];
}

/**
 * The group a new account should copy, if any.
 *
 * `undefined` is not the same as `null` here: it is what every caller that does
 * not care about groups leaves out, and it means "use the default". `null` is
 * the explicit opt-out, used by bootstrap so that a default added later never
 * silently captures the first admin.
 */
async function resolveGroupForCreate(
  groupId: string | null | undefined,
): Promise<UserGroup | null> {
  if (groupId === null) return null;
  if (groupId === undefined) return getDefaultGroup();

  const group = await getGroupById(groupId);
  if (!group) throw new GroupNotFoundError(groupId);
  return group;
}

/**
 * Merge an access-scope field, keeping `null` distinguishable from "absent".
 *
 * `??` is the wrong tool for these fields now that they are nullable: it would
 * skip a deliberate `null` ("unrestricted") and fall through to the next
 * value, silently widening a scope the admin narrowed on purpose. Only a
 * missing field (`undefined`) falls through, and the group — when there is
 * one — is not a fallback but the winner.
 */
function pickScope<T>(groupValue: T | undefined, inputValue: T | undefined, fallback: T): T {
  if (groupValue !== undefined) return groupValue;
  if (inputValue !== undefined) return inputValue;
  return fallback;
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

/**
 * Create a new user.
 *
 * Hashes the password with bcrypt (12 rounds) before storage.
 * Throws `UsernameConflictError` if the username is taken.
 */
export async function createUser(input: CreateUserInput): Promise<User> {
  const passwordHash = await hashPassword(input.password);
  const id = generateId();
  const now = new Date().toISOString();

  // The group is read and the account written in one transaction: a group
  // edited between the two would otherwise be copied in its old state into a
  // row that group propagation had already passed over. The password hash
  // stays outside — bcrypt is deliberately slow, and the write lock should
  // not be held for it.
  return withTransaction(async () => {
    const group = await resolveGroupForCreate(input.groupId);

    const user: User = UserSchema.parse({
      id,
      username: input.username,
      passwordHash,
      role: input.role ?? "user",
      displayName: input.displayName ?? input.username,
      timezone: input.timezone ?? DEFAULT_TIMEZONE,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
      groupId: group?.id ?? null,
      quotaType: input.quotaType ?? DEFAULT_USER_ALLOCATION.quotaType,
      quotaLimit: input.quotaLimit ?? DEFAULT_USER_ALLOCATION.quotaLimit,
      quotaUsed: 0,
      maxActiveKeys: input.maxActiveKeys ?? DEFAULT_USER_ALLOCATION.maxActiveKeys,
      // A group that resolves wins outright, `null` included: its template is
      // the account's scope, and falling through to the input on a null group
      // value would hand the account a wider scope than the group describes.
      allowedModels: pickScope(
        group ? group.allowedModels : undefined,
        input.allowedModels,
        DEFAULT_USER_ALLOCATION.allowedModels,
      ),
      allowedSearchProviders: pickScope(
        group ? group.allowedSearchProviders : undefined,
        input.allowedSearchProviders,
        DEFAULT_USER_ALLOCATION.allowedSearchProviders,
      ),
      allowedPlans: pickScope(
        group ? group.allowedPlans : undefined,
        input.allowedPlans,
        DEFAULT_USER_ALLOCATION.allowedPlans,
      ),
    });

    // ATOMIC CONFLICT CHECK + INSERT.
    //
    // The Redis version needed SETNX on a secondary index to avoid a TOCTOU
    // race between two concurrent createUser() calls. Here the UNIQUE index on
    // `username` makes the check and the write a single statement, so the race
    // cannot exist — and the secondary index can no longer drift out of sync
    // with the record it points at.
    try {
      run(
        `INSERT INTO users
           (id, username, password_hash, role, display_name, timezone,
            created_at, updated_at, last_login_at, group_id, quota_type,
            quota_limit, quota_used, max_active_keys, allowed_models,
            allowed_search_providers, allowed_plans)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          user.id,
          user.username,
          user.passwordHash,
          user.role,
          user.displayName,
          user.timezone ?? DEFAULT_TIMEZONE,
          user.createdAt,
          user.updatedAt,
          null,
          user.groupId,
          user.quotaType,
          user.quotaLimit,
          user.quotaUsed,
          user.maxActiveKeys,
          JSON.stringify(user.allowedModels),
          JSON.stringify(user.allowedSearchProviders),
          JSON.stringify(user.allowedPlans),
        ],
      );
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new UsernameConflictError(user.username);
      }
      throw err;
    }

    return user;
  });
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

/** Look up a user by id. Returns null if not found. */
export async function getUserById(userId: string): Promise<User | null> {
  if (!userId) return null;
  return getOne("SELECT * FROM users WHERE id = ?", [userId], rowToUser);
}

/** Look up a user by username. Returns null if not found. */
export async function getUserByUsername(username: string): Promise<User | null> {
  if (!username) return null;
  return getOne("SELECT * FROM users WHERE username = ?", [username], rowToUser);
}

/**
 * List users (paginated). Cursor is `last_user.username` for simplicity.
 *
 * The Redis version SCANned the whole keyspace and filtered out the secondary
 * index before reading each record, because a blind HGETALL on an index key
 * throws WRONGTYPE. Here it is one indexed query, and pagination is a real
 * `LIMIT`/`WHERE` instead of "read everything, then slice".
 */
export async function listUsers(
  opts: { limit?: number; cursor?: string; q?: string } = {},
): Promise<{
  users: User[];
  nextCursor: string | null;
}> {
  const limit = Math.max(1, Math.min(opts.limit ?? 50, 200));
  const q = opts.q?.trim().toLowerCase() ?? "";

  // Fetch one extra row to learn whether another page exists without a
  // second COUNT query. `q` matches username or display name, case-insensitively,
  // and composes with the cursor so pages remain stable while filtering.
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.cursor) {
    where.push("username > ?");
    params.push(opts.cursor);
  }
  if (q) {
    where.push("(LOWER(username) LIKE ? OR LOWER(COALESCE(display_name, '')) LIKE ?)");
    params.push(`%${q}%`, `%${q}%`);
  }
  const rows = getAll(
    `SELECT * FROM users ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY username ASC LIMIT ?`,
    [...params, limit + 1],
    rowToUser,
  );

  const hasMore = rows.length > limit;
  const users = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? (users[users.length - 1]?.username ?? null) : null;
  return { users, nextCursor };
}

/**
 * The true account total, independent of any page of `listUsers`.
 *
 * The overview used to print `users.length` from a username-ordered page of at
 * most 200, so a deployment with more accounts than one page reported the page
 * size as its total. A COUNT is the only honest answer to "how many accounts".
 */
export async function countUsers(): Promise<number> {
  const row = getOne<{ n: number }>("SELECT COUNT(*) AS n FROM users", [], (r) => ({
    n: Number((r as { n: unknown }).n),
  }));
  return row?.n ?? 0;
}

/**
 * The newest accounts, by creation time — not a re-sort of a username page.
 *
 * `listUsers` orders by username for stable pagination; slicing "recent" out of
 * that page answers "which of the first 200 names are newest", which is not the
 * question the overview asks. This reads the newest rows directly.
 */
export async function listRecentUsers(limit = 5): Promise<User[]> {
  const n = Math.max(1, Math.min(limit, 50));
  return getAll("SELECT * FROM users ORDER BY created_at DESC LIMIT ?", [n], rowToUser);
}

/** Verify a password against the stored hash. Returns the user on match, null otherwise. */
export async function verifyUserCredentials(
  username: string,
  password: string,
): Promise<User | null> {
  const user = await getUserByUsername(username);
  if (!user) return null;
  const { verifyPassword } = await import("../crypto/password");
  const ok = await verifyPassword(password, user.passwordHash);
  return ok ? user : null;
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

/**
 * Apply a partial update to a user. Returns the updated user, or null if not
 * found. Throws `GroupNotFoundError` if `groupId` names a group that is gone.
 *
 * ## While a group is assigned, the group owns the access scope
 *
 * A one-off model list typed on a grouped account would be erased by the next
 * group edit — the propagation copies the template onto every member and has no
 * way to know the row was meant to differ. So the three `allowed*` fields come
 * from the group and the patch is ignored, which makes the screen agree with
 * what happens later. Un-grouping (`groupId: null`) frees them again.
 *
 * Quota, its usage counter and the active-key cap are not scope: they belong to
 * the account, so they are always taken from the patch or the row and a group
 * never overwrites them.
 */
export async function updateUser(
  userId: string,
  patch: UpdateUserInput,
): Promise<User | null> {
  return withTransaction(async () => {
    const existing = await getUserById(userId);
    if (!existing) return null;

    const targetGroupId =
      patch.groupId !== undefined ? patch.groupId : existing.groupId;

    let group: UserGroup | null = null;
    if (targetGroupId !== null) {
      group = await getGroupById(targetGroupId);
      if (!group) throw new GroupNotFoundError(targetGroupId);
    }

    const now = new Date().toISOString();
    const merged: User = {
      ...existing,
      displayName: patch.displayName ?? existing.displayName,
      timezone: patch.timezone ?? existing.timezone,
      role: patch.role ?? existing.role,
      groupId: group ? group.id : null,
      quotaType: patch.quotaType ?? existing.quotaType,
      quotaLimit: patch.quotaLimit ?? existing.quotaLimit,
      quotaUsed: patch.quotaUsed ?? existing.quotaUsed,
      maxActiveKeys: patch.maxActiveKeys ?? existing.maxActiveKeys,
      allowedModels: group
        ? group.allowedModels
        : patch.allowedModels !== undefined
          ? patch.allowedModels
          : existing.allowedModels,
      allowedSearchProviders: group
        ? group.allowedSearchProviders
        : patch.allowedSearchProviders !== undefined
          ? patch.allowedSearchProviders
          : existing.allowedSearchProviders,
      allowedPlans: group
        ? group.allowedPlans
        : patch.allowedPlans !== undefined
          ? patch.allowedPlans
          : existing.allowedPlans,
      updatedAt: now,
    };
    // Re-validate.
    const validated = UserSchema.parse(merged);

    run(
      `UPDATE users SET
         display_name = ?, timezone = ?, role = ?, group_id = ?, quota_type = ?,
         quota_limit = ?, quota_used = ?, max_active_keys = ?,
         allowed_models = ?, allowed_search_providers = ?, allowed_plans = ?,
         updated_at = ?
       WHERE id = ?`,
      [
        validated.displayName,
        validated.timezone ?? DEFAULT_TIMEZONE,
        validated.role,
        validated.groupId,
        validated.quotaType,
        validated.quotaLimit,
        validated.quotaUsed,
        validated.maxActiveKeys,
        JSON.stringify(validated.allowedModels),
        JSON.stringify(validated.allowedSearchProviders),
        JSON.stringify(validated.allowedPlans),
        validated.updatedAt,
        userId,
      ],
    );

    return validated;
  });
}

/** Reset a user's password and return the new plaintext. */
export async function resetUserPassword(
  userId: string,
  newPassword: string,
): Promise<User | null> {
  const existing = await getUserById(userId);
  if (!existing) return null;

  const passwordHash = await hashPassword(newPassword);
  const now = new Date().toISOString();
  run("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?", [
    passwordHash,
    now,
    userId,
  ]);
  return { ...existing, passwordHash, updatedAt: now };
}

/** Record a successful login (updates lastLoginAt timestamp). */
export async function touchLastLogin(userId: string): Promise<void> {
  const now = new Date().toISOString();
  run("UPDATE users SET last_login_at = ? WHERE id = ?", [now, userId]);
}

/**
 * Atomically add `delta` to a user's consumed-quota counter.
 *
 * This is the write half of the "quota lives on the user" model: every
 * successful proxied request — no matter which of the user's keys carried
 * it — decrements the same pool. Doing the arithmetic in the UPDATE statement
 * keeps concurrent requests from losing updates the way a read-modify-write
 * would.
 *
 * Returns the fresh user record so callers can render remaining balance
 * without a second round trip. Returns null if the user vanished mid-flight.
 */
export async function incrementUserQuotaUsed(
  userId: string,
  delta: number,
): Promise<User | null> {
  if (!Number.isFinite(delta) || delta < 0) {
    throw new RangeError("delta must be a non-negative finite number");
  }
  if (delta === 0) return getUserById(userId);

  run("UPDATE users SET quota_used = quota_used + ? WHERE id = ?", [delta, userId]);
  return getUserById(userId);
}

/**
 * Remaining quota for a user, in the same integer unit as `quotaLimit`.
 * Never negative — an overshooting request shows 0 remaining rather than a
 * balance that reads like a debt.
 */
export function remainingQuota(user: Pick<User, "quotaLimit" | "quotaUsed">): number {
  return Math.max(0, user.quotaLimit - user.quotaUsed);
}

/** Hard-delete: remove the user. Cascades to their API keys via the FK. */
export async function deleteUser(userId: string): Promise<boolean> {
  return run("DELETE FROM users WHERE id = ?", [userId]) > 0;
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

/**
 * Create the very first admin if no user exists. Used on initial deploy.
 * Idempotent: returns null if a user already exists.
 */
export async function bootstrapAdminIfNeeded(args: {
  username: string;
  password: string;
}): Promise<User | null> {
  // The Redis version set a `meta:initialized` flag with SETNX. Here the
  // PRIMARY KEY on `meta.key` gives the same once-only guarantee: a second
  // concurrent insert violates it and is ignored.
  const already = getOne<{ value: string }>(
    "SELECT value FROM meta WHERE key = ?",
    ["initialized"],
  );
  if (already) return null;

  const existing = await getUserByUsername(args.username);
  if (existing) {
    run("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)", ["initialized", "1"]);
    return null;
  }

  // Explicitly ungrouped: bootstrap may run long before an admin configures a
  // default group, and it must not change meaning if one is added later.
  const user = await createUser({
    username: args.username,
    password: args.password,
    role: "admin",
    displayName: "Initial Admin",
    groupId: null,
  });
  run("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)", ["initialized", "1"]);
  return user;
}

// Keep the connection import referenced for type-checkers that prune unused
// imports differently across bundlers; getDb is used by the transaction paths.
void getDb;
