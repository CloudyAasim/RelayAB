/**
 * src/lib/db/groups.ts
 *
 * Repository for `UserGroup` — the reusable access-scope template an admin
 * assigns to accounts.
 *
 * ## Scope templates, not quota templates
 *
 * A group says which models, search services and plans its members may reach.
 * Quota and the active-key cap are per-account resources and are never read
 * from, written to, or reset by a group.
 *
 * ## Copied, not inherited
 *
 * The scope is **copied** onto every member when the group is assigned, and
 * copied again onto every member when the group is edited. Both happen in one
 * transaction, so no member is ever half-updated.
 *
 * Everything that enforces access still reads `users.*`. A live lookup would
 * have been smaller, but it puts a join in front of the hottest read in the app
 * *and* lets a member's access change underneath a request already in flight.
 */
import { generateId } from "../crypto/hashing";
import { UserGroupSchema, type UserGroup } from "./types";
import { getAll, getOne, isUniqueViolation, rowToUserGroup, run, withTransaction } from "./sqlite";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class GroupNameConflictError extends Error {
  constructor(public readonly name: string) {
    super(`Group name already exists: ${name}`);
    this.name = "GroupNameConflictError";
  }
}

export class GroupNotFoundError extends Error {
  constructor(public readonly groupId: string) {
    super(`Group not found: ${groupId}`);
    this.name = "GroupNotFoundError";
  }
}

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export interface CreateGroupInput {
  name: string;
  description?: string | null;
  /**
   * `null` = unrestricted; `[]` = nothing. Absent = nothing: a create request
   * that omits the field must not produce a group that reaches everything.
   */
  allowedModels?: string[] | null;
  allowedSearchProviders?: string[] | null;
  allowedPlans?: string[];
}

export interface UpdateGroupInput {
  name?: string;
  description?: string | null;
  /**
   * `undefined` keeps the current value; `null` and `[]` are both deliberate
   * answers and must survive the merge (see `pickScope` in users.ts for why
   * `??` is the wrong tool here).
   */
  allowedModels?: string[] | null;
  allowedSearchProviders?: string[] | null;
  allowedPlans?: string[];
}

/** `meta` key holding the group new accounts are assigned when none is named. */
const DEFAULT_GROUP_META_KEY = "default_user_group_id";

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

/**
 * Create a group. Throws `GroupNameConflictError` if the name is taken.
 *
 * A new group has no members, so there is nothing to propagate yet — the
 * template only reaches an account when it is assigned one.
 */
export async function createGroup(input: CreateGroupInput): Promise<UserGroup> {
  const now = new Date().toISOString();
  const group = UserGroupSchema.parse({
    id: generateId(),
    name: input.name.trim(),
    description: input.description ?? null,
    // Absent means "nothing granted", not "everything": a create request that
    // never mentions these fields must not reach the whole catalogue. `null`
    // (unrestricted) is only ever written when the caller says so, so the test
    // is `!== undefined` — `?? []` would also swallow a deliberate null.
    allowedModels: input.allowedModels !== undefined ? input.allowedModels : [],
    allowedSearchProviders:
      input.allowedSearchProviders !== undefined ? input.allowedSearchProviders : [],
    allowedPlans: input.allowedPlans !== undefined ? input.allowedPlans : [],
    createdAt: now,
    updatedAt: now,
  });

  try {
    run(
      `INSERT INTO user_groups
         (id, name, description, allowed_models, allowed_search_providers,
          allowed_plans, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      [
        group.id,
        group.name,
        group.description,
        JSON.stringify(group.allowedModels),
        JSON.stringify(group.allowedSearchProviders),
        JSON.stringify(group.allowedPlans),
        group.createdAt,
        group.updatedAt,
      ],
    );
  } catch (err) {
    if (isUniqueViolation(err)) throw new GroupNameConflictError(group.name);
    throw err;
  }

  return group;
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

export async function getGroupById(groupId: string): Promise<UserGroup | null> {
  if (!groupId) return null;
  return getOne("SELECT * FROM user_groups WHERE id = ?", [groupId], rowToUserGroup);
}

/** Every group, by name — the order the admin list shows. */
export async function listGroups(): Promise<UserGroup[]> {
  return getAll("SELECT * FROM user_groups ORDER BY name ASC", [], rowToUserGroup);
}

/**
 * Member counts keyed by group id.
 *
 * Read as one grouped query rather than one count per group: the list page
 * renders every group, and a per-row `COUNT(*)` is the N+1 that turns a short
 * list into a page of round trips.
 */
export async function groupMemberCounts(): Promise<Map<string, number>> {
  const rows = getAll<{ group_id: string; count: number }>(
    `SELECT group_id, COUNT(*) AS count
       FROM users
      WHERE group_id IS NOT NULL
      GROUP BY group_id`,
    [],
    (row) => ({ group_id: String(row.group_id), count: Number(row.count ?? 0) }),
  );
  return new Map(rows.map((row) => [row.group_id, row.count]));
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

/**
 * Apply a partial update to a group and push the new scope onto every member.
 *
 * The two writes share a transaction: a member that was updated while the group
 * row was not would keep access the group no longer describes, and nothing
 * would ever bring it back in line. Returns null if the group does not exist.
 *
 * The member UPDATE touches only the three access columns. Quota, its usage
 * counter and the active-key cap stay exactly as each account had them.
 */
export async function updateGroup(
  groupId: string,
  patch: UpdateGroupInput,
): Promise<UserGroup | null> {
  return withTransaction(async () => {
    const existing = await getGroupById(groupId);
    if (!existing) return null;

    const now = new Date().toISOString();
    const merged = UserGroupSchema.parse({
      ...existing,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      description: patch.description !== undefined ? patch.description : existing.description,
      // `!== undefined`, not `??`: a deliberate `null` ("unrestricted") must
      // overwrite a narrowed list, not fall through to it.
      allowedModels: patch.allowedModels !== undefined ? patch.allowedModels : existing.allowedModels,
      allowedSearchProviders:
        patch.allowedSearchProviders !== undefined
          ? patch.allowedSearchProviders
          : existing.allowedSearchProviders,
      allowedPlans: patch.allowedPlans !== undefined ? patch.allowedPlans : existing.allowedPlans,
      updatedAt: now,
    });

    try {
      run(
        `UPDATE user_groups SET
           name = ?, description = ?, allowed_models = ?,
           allowed_search_providers = ?, allowed_plans = ?, updated_at = ?
         WHERE id = ?`,
        [
          merged.name,
          merged.description,
          JSON.stringify(merged.allowedModels),
          JSON.stringify(merged.allowedSearchProviders),
          JSON.stringify(merged.allowedPlans),
          merged.updatedAt,
          groupId,
        ],
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw new GroupNameConflictError(merged.name);
      throw err;
    }

    run(
      `UPDATE users SET
         allowed_models = ?, allowed_search_providers = ?, allowed_plans = ?,
         updated_at = ?
       WHERE group_id = ?`,
      [
        JSON.stringify(merged.allowedModels),
        JSON.stringify(merged.allowedSearchProviders),
        JSON.stringify(merged.allowedPlans),
        now,
        groupId,
      ],
    );

    return merged;
  });
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

/**
 * Delete a group, leaving its members in place with the policy they already
 * carry.
 *
 * Nothing is reset. The members were given those limits by an admin, and
 * deleting the template is not a statement about what the accounts should be
 * allowed to do — it only stops future edits from reaching them. The
 * `group_id` pointer is cleared so the rows stop claiming a group that no
 * longer exists, and the default-group pointer is cleared with it, or the next
 * registration would resolve to a group that is gone.
 *
 * Returns false if the group was already absent.
 */
export async function deleteGroup(groupId: string): Promise<boolean> {
  return withTransaction(async () => {
    const existing = await getGroupById(groupId);
    if (!existing) return false;

    run("UPDATE users SET group_id = NULL WHERE group_id = ?", [groupId]);
    run("DELETE FROM user_groups WHERE id = ?", [groupId]);

    const defaultId = await getDefaultGroupId();
    if (defaultId === groupId) {
      run("DELETE FROM meta WHERE key = ?", [DEFAULT_GROUP_META_KEY]);
    }
    return true;
  });
}

// ---------------------------------------------------------------------------
// Default group
// ---------------------------------------------------------------------------

/** The group a new account lands in when registration names none. */
export async function getDefaultGroupId(): Promise<string | null> {
  const row = getOne<{ value: string }>("SELECT value FROM meta WHERE key = ?", [
    DEFAULT_GROUP_META_KEY,
  ]);
  return row?.value ? String(row.value) : null;
}

/**
 * The default group, resolved.
 *
 * A pointer at a missing group reads as "no default" rather than an error:
 * registration must not fail because an admin removed a group through a path
 * that did not clean up after itself.
 */
export async function getDefaultGroup(): Promise<UserGroup | null> {
  const id = await getDefaultGroupId();
  return id ? getGroupById(id) : null;
}

/**
 * Point new accounts at `groupId`, or at nothing when null.
 *
 * Throws `GroupNotFoundError` for an unknown id — a default that names nothing
 * would silently stop applying, which is the failure mode this setting exists
 * to avoid.
 */
export async function setDefaultGroupId(groupId: string | null): Promise<void> {
  if (groupId === null) {
    run("DELETE FROM meta WHERE key = ?", [DEFAULT_GROUP_META_KEY]);
    return;
  }

  const group = await getGroupById(groupId);
  if (!group) throw new GroupNotFoundError(groupId);

  run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", [
    DEFAULT_GROUP_META_KEY,
    group.id,
  ]);
}
