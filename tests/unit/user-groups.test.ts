/**
 * tests/unit/user-groups.test.ts
 *
 * The group template's contract:
 *   - assignment copies the access scope onto the account (materialisation),
 *   - editing a group propagates the scope to every member, and never touches
 *     quota, its usage counter or the key cap,
 *   - deleting a group ungroups its members but leaves their scope alone,
 *   - the default group is applied only when creation does not name one,
 *   - pruning an unknown model may empty a list: `[]` is now "nothing", so the
 *     pruned-empty state is safe to persist (only key lists keep their
 *     emptiness guard, because empty on a key still means "no narrowing").
 */
import { describe, it, expect, beforeEach } from "vitest";

import { __resetDbForTest, getDb, pruneUnknownModels, run } from "@/lib/db/sqlite";
import {
  createGroup,
  deleteGroup,
  getDefaultGroupId,
  getDefaultGroup,
  getGroupById,
  GroupNameConflictError,
  GroupNotFoundError,
  groupMemberCounts,
  listGroups,
  setDefaultGroupId,
  updateGroup,
} from "@/lib/db/groups";
import { createUser, getUserById, updateUser } from "@/lib/db/users";
import { createApiKey, getApiKeyById } from "@/lib/db/keys";
import { createProvider } from "@/lib/db/providers";
import { createMediaProvider } from "@/lib/db/media-providers";

beforeEach(() => {
  __resetDbForTest();
});

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

describe("group CRUD", () => {
  it("creates a group with defaults and trims its name", async () => {
    const group = await createGroup({ name: "  Starter  " });

    expect(group.name).toBe("Starter");
    expect(group.description).toBeNull();
    // A create request that names no scope grants none. "Everything" is `null`
    // and has to be asked for explicitly (see the test below); the old default
    // of null meant an admin who ticked nothing silently created an open group.
    expect(group.allowedModels).toEqual([]);
    expect(group.allowedSearchProviders).toEqual([]);
    expect(group.allowedPlans).toEqual([]);
    // Quota and the key cap are account resources and have no group column.
    expect(group).not.toHaveProperty("quotaLimit");
    expect(group).not.toHaveProperty("quotaType");
    expect(group).not.toHaveProperty("maxActiveKeys");

    expect((await getGroupById(group.id))?.id).toBe(group.id);
    expect((await listGroups()).map((row) => row.name)).toEqual(["Starter"]);
  });

  it("keeps an explicit null as 'everything', distinct from an omitted scope", async () => {
    // The whole point of the null/[] split: the admin UI sends null when the
    // "all models" toggle is on, and that must survive the create path.
    const group = await createGroup({
      name: "Everything",
      allowedModels: null,
      allowedSearchProviders: null,
    });

    expect(group.allowedModels).toBeNull();
    expect(group.allowedSearchProviders).toBeNull();
    expect(await getGroupById(group.id)).toMatchObject({
      allowedModels: null,
      allowedSearchProviders: null,
    });
  });

  it("rejects a duplicate name, including a rename onto an existing one", async () => {
    await createGroup({ name: "Alpha" });
    const beta = await createGroup({ name: "Beta" });

    await expect(createGroup({ name: "Alpha" })).rejects.toBeInstanceOf(
      GroupNameConflictError,
    );
    await expect(updateGroup(beta.id, { name: "Alpha" })).rejects.toBeInstanceOf(
      GroupNameConflictError,
    );
  });

  it("returns null when updating or deleting an absent group", async () => {
    expect(await updateGroup("missing", { allowedModels: ["x"] })).toBeNull();
    expect(await deleteGroup("missing")).toBe(false);
    expect(await getGroupById("")).toBeNull();
  });

  it("counts members from the group pointer", async () => {
    const group = await createGroup({ name: "Paid" });
    await createUser({ username: "member-a", password: "pw", groupId: group.id });
    await createUser({ username: "member-b", password: "pw", groupId: group.id });
    await createUser({ username: "free", password: "pw", groupId: null });

    const counts = await groupMemberCounts();
    expect(counts.get(group.id)).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Default group / creation
// ---------------------------------------------------------------------------

describe("default group", () => {
  it("applies its access scope to a new account that names no group", async () => {
    const group = await createGroup({
      name: "Starter",
      allowedModels: ["m-1"],
      allowedSearchProviders: ["s-1"],
      allowedPlans: ["p-1"],
    });
    await setDefaultGroupId(group.id);

    // The caller's own scope loses to the group's — the template is the
    // promise, and a stray patch must not weaken it. Quota is the opposite:
    // the group has no say, so the account's own value survives.
    const user = await createUser({
      username: "alice",
      password: "pw",
      quotaType: "tokens",
      quotaLimit: 5000,
      maxActiveKeys: 2,
      allowedModels: ["ignored"],
    });

    expect(user.groupId).toBe(group.id);
    expect(user.allowedModels).toEqual(["m-1"]);
    expect(user.allowedSearchProviders).toEqual(["s-1"]);
    expect(user.allowedPlans).toEqual(["p-1"]);
    expect(user.quotaType).toBe("tokens");
    expect(user.quotaLimit).toBe(5000);
    expect(user.maxActiveKeys).toBe(2);
  });

  it("is skipped when creation explicitly passes null", async () => {
    const group = await createGroup({ name: "Starter", allowedModels: ["m-1"] });
    await setDefaultGroupId(group.id);

    const user = await createUser({ username: "bob", password: "pw", groupId: null, quotaLimit: 7 });
    expect(user.groupId).toBeNull();
    // No group won, and the caller named no scope, so the deployment default
    // applies — unrestricted, spelt null.
    expect(user.allowedModels).toBeNull();
    expect(user.quotaLimit).toBe(7);
  });

  it("rejects an unknown group id on creation and on update", async () => {
    await expect(
      createUser({ username: "carol", password: "pw", groupId: "nope" }),
    ).rejects.toBeInstanceOf(GroupNotFoundError);

    const user = await createUser({ username: "dave", password: "pw", groupId: null });
    await expect(updateUser(user.id, { groupId: "nope" })).rejects.toBeInstanceOf(
      GroupNotFoundError,
    );
  });

  it("refuses to point at a group that does not exist, and clears with null", async () => {
    await expect(setDefaultGroupId("nope")).rejects.toBeInstanceOf(GroupNotFoundError);

    const group = await createGroup({ name: "Starter" });
    await setDefaultGroupId(group.id);
    expect(await getDefaultGroupId()).toBe(group.id);
    expect((await getDefaultGroup())?.id).toBe(group.id);

    await setDefaultGroupId(null);
    expect(await getDefaultGroupId()).toBeNull();
    expect(await getDefaultGroup()).toBeNull();
  });

  it("reads a dangling default pointer as no default", async () => {
    const group = await createGroup({ name: "Starter" });
    await setDefaultGroupId(group.id);
    // Simulate a removal path that did not clean up the meta row.
    run("DELETE FROM user_groups WHERE id = ?", [group.id]);

    expect(await getDefaultGroupId()).toBe(group.id);
    expect(await getDefaultGroup()).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Propagation / materialisation
// ---------------------------------------------------------------------------

describe("propagation", () => {
  it("pushes an edited scope onto every member but leaves quota and the key cap alone", async () => {
    const group = await createGroup({ name: "Team", allowedModels: ["old"] });
    const member = await createUser({
      username: "erin",
      password: "pw",
      groupId: group.id,
      quotaLimit: 100,
      maxActiveKeys: 1,
    });
    run("UPDATE users SET quota_used = 40 WHERE id = ?", [member.id]);

    const updated = await updateGroup(group.id, {
      allowedModels: ["new"],
      allowedSearchProviders: ["s"],
      allowedPlans: ["p"],
    });
    expect(updated?.allowedModels).toEqual(["new"]);

    const after = await getUserById(member.id);
    expect(after).not.toBeNull();
    expect(after!.groupId).toBe(group.id);
    expect(after!.allowedModels).toEqual(["new"]);
    expect(after!.allowedSearchProviders).toEqual(["s"]);
    expect(after!.allowedPlans).toEqual(["p"]);
    // Account-owned resources carry on untouched, including the spending
    // counter.
    expect(after!.quotaLimit).toBe(100);
    expect(after!.maxActiveKeys).toBe(1);
    expect(after!.quotaUsed).toBe(40);
  });

  it("ignores access patches while grouped, but still applies quota patches", async () => {
    const group = await createGroup({
      name: "Team",
      allowedModels: ["a"],
    });
    const member = await createUser({ username: "frank", password: "pw", groupId: group.id });

    const stillGrouped = await updateUser(member.id, {
      quotaLimit: 999,
      allowedModels: ["z"],
      displayName: "Frank",
    });
    // The group owns the scope, so the one-off model list is discarded.
    expect(stillGrouped!.allowedModels).toEqual(["a"]);
    // Quota is the account's own, so the same patch lands.
    expect(stillGrouped!.quotaLimit).toBe(999);
    expect(stillGrouped!.displayName).toBe("Frank");

    const detached = await updateUser(member.id, {
      groupId: null,
      quotaLimit: 123,
      allowedModels: ["k"],
    });
    expect(detached!.groupId).toBeNull();
    expect(detached!.quotaLimit).toBe(123);
    expect(detached!.allowedModels).toEqual(["k"]);
  });

  it("deleting a group ungroups its members, keeps their scope, and clears the default", async () => {
    const group = await createGroup({
      name: "Team",
      allowedModels: ["a"],
    });
    await setDefaultGroupId(group.id);
    const member = await createUser({ username: "gina", password: "pw", quotaLimit: 50 });
    expect(member.groupId).toBe(group.id);

    expect(await deleteGroup(group.id)).toBe(true);

    const after = await getUserById(member.id);
    expect(after!.groupId).toBeNull();
    expect(after!.allowedModels).toEqual(["a"]);
    expect(after!.quotaLimit).toBe(50);
    expect(await getDefaultGroupId()).toBeNull();
    expect(await getGroupById(group.id)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Pruning unknown models
// ---------------------------------------------------------------------------

describe("pruneUnknownModels", () => {
  async function seedCatalogue() {
    await createProvider({
      name: "Text",
      kind: "openai",
      apiKey: "k",
      modelMapping: { "keep-text": "up-text" },
    });
    await createMediaProvider({
      name: "Media",
      baseUrl: "https://media.test",
      apiKey: "k",
      models: {
        "keep-image": { upstreamId: "keep-image", pricePerItem: 1, enabled: true },
      },
    });
  }

  it("removes an unknown id from users, groups and keys", async () => {
    await seedCatalogue();
    const group = await createGroup({
      name: "Team",
      allowedModels: ["keep-text", "gone"],
    });
    const user = await createUser({
      username: "hank",
      password: "pw",
      groupId: group.id,
      allowedModels: ["keep-text", "gone"],
    });
    const { key } = await createApiKey({
      userId: user.id,
      label: "narrow",
      allowedModels: ["keep-image", "gone"],
    });

    const rewritten = pruneUnknownModels(getDb());
    expect(rewritten).toBe(3);

    expect((await getUserById(user.id))!.allowedModels).toEqual(["keep-text"]);
    expect((await getGroupById(group.id))!.allowedModels).toEqual(["keep-text"]);
    expect((await getApiKeyById(key.id))!.allowedModels).toEqual(["keep-image"]);
  });

  it("prunes to an empty list, which still means nothing", async () => {
    // No provider knows this id. Under the old "[] means every model" rule the
    // prune had to keep such grants alive; now `[]` is "nothing at all", so the
    // honest rewrite is an empty list, and the account stays as closed as the
    // admin intended.
    const user = await createUser({
      username: "ivy",
      password: "pw",
      groupId: null,
      allowedModels: ["gone"],
    });

    expect(pruneUnknownModels(getDb())).toBe(1);
    expect((await getUserById(user.id))!.allowedModels).toEqual([]);
  });

  it("is a fixed point", async () => {
    await seedCatalogue();
    const user = await createUser({
      username: "jane",
      password: "pw",
      groupId: null,
      allowedModels: ["keep-text", "gone"],
    });

    expect(pruneUnknownModels(getDb())).toBe(1);
    expect(pruneUnknownModels(getDb())).toBe(0);
    expect((await getUserById(user.id))!.allowedModels).toEqual(["keep-text"]);
  });
});
