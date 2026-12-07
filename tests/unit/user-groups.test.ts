/**
 * tests/unit/user-groups.test.ts
 *
 * The group template's contract:
 *   - assignment copies the policy onto the account (materialisation),
 *   - editing a group propagates to every member, without touching quota used,
 *   - deleting a group ungroups its members but leaves their policy alone,
 *   - the default group is applied only when creation does not name one,
 *   - pruning an unknown model never empties a whitelist (`[]` means "all").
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
    expect(group.quotaLimit).toBe(0);
    expect(group.allowedModels).toEqual([]);
    expect(group.allowedPlans).toEqual([]);

    expect((await getGroupById(group.id))?.id).toBe(group.id);
    expect((await listGroups()).map((row) => row.name)).toEqual(["Starter"]);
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
    expect(await updateGroup("missing", { quotaLimit: 1 })).toBeNull();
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
  it("applies to a new account that names no group", async () => {
    const group = await createGroup({
      name: "Starter",
      quotaType: "tokens",
      quotaLimit: 5000,
      maxActiveKeys: 2,
      allowedModels: ["m-1"],
      allowedSearchProviders: ["s-1"],
      allowedPlans: ["p-1"],
    });
    await setDefaultGroupId(group.id);

    // The caller's own allocation loses to the group's — the template is the
    // promise, and a stray patch must not weaken it.
    const user = await createUser({
      username: "alice",
      password: "pw",
      quotaLimit: 1,
      allowedModels: ["ignored"],
    });

    expect(user.groupId).toBe(group.id);
    expect(user.quotaType).toBe("tokens");
    expect(user.quotaLimit).toBe(5000);
    expect(user.maxActiveKeys).toBe(2);
    expect(user.allowedModels).toEqual(["m-1"]);
    expect(user.allowedSearchProviders).toEqual(["s-1"]);
    expect(user.allowedPlans).toEqual(["p-1"]);
  });

  it("is skipped when creation explicitly passes null", async () => {
    const group = await createGroup({ name: "Starter", quotaLimit: 900 });
    await setDefaultGroupId(group.id);

    const user = await createUser({ username: "bob", password: "pw", groupId: null, quotaLimit: 7 });
    expect(user.groupId).toBeNull();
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
  it("pushes an edited policy onto every member but preserves quota used", async () => {
    const group = await createGroup({
      name: "Team",
      quotaLimit: 100,
      maxActiveKeys: 1,
      allowedModels: ["old"],
    });
    const member = await createUser({ username: "erin", password: "pw", groupId: group.id });
    run("UPDATE users SET quota_used = 40 WHERE id = ?", [member.id]);

    const updated = await updateGroup(group.id, {
      quotaLimit: 200,
      maxActiveKeys: 3,
      allowedModels: ["new"],
      allowedSearchProviders: ["s"],
      allowedPlans: ["p"],
    });
    expect(updated?.quotaLimit).toBe(200);

    const after = await getUserById(member.id);
    expect(after).not.toBeNull();
    expect(after!.groupId).toBe(group.id);
    expect(after!.quotaLimit).toBe(200);
    expect(after!.maxActiveKeys).toBe(3);
    expect(after!.allowedModels).toEqual(["new"]);
    expect(after!.allowedSearchProviders).toEqual(["s"]);
    expect(after!.allowedPlans).toEqual(["p"]);
    // Spending is not a template field.
    expect(after!.quotaUsed).toBe(40);
  });

  it("ignores allocation patches while grouped, and applies them once detached", async () => {
    const group = await createGroup({
      name: "Team",
      quotaLimit: 100,
      allowedModels: ["a"],
    });
    const member = await createUser({ username: "frank", password: "pw", groupId: group.id });

    const stillGrouped = await updateUser(member.id, {
      quotaLimit: 999,
      allowedModels: ["z"],
      displayName: "Frank",
    });
    expect(stillGrouped!.quotaLimit).toBe(100);
    expect(stillGrouped!.allowedModels).toEqual(["a"]);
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

  it("deleting a group ungroups its members, keeps their policy, and clears the default", async () => {
    const group = await createGroup({
      name: "Team",
      quotaLimit: 50,
      allowedModels: ["a"],
    });
    await setDefaultGroupId(group.id);
    const member = await createUser({ username: "gina", password: "pw" });
    expect(member.groupId).toBe(group.id);

    expect(await deleteGroup(group.id)).toBe(true);

    const after = await getUserById(member.id);
    expect(after!.groupId).toBeNull();
    expect(after!.quotaLimit).toBe(50);
    expect(after!.allowedModels).toEqual(["a"]);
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

  it("keeps the grant when pruning would empty the list", async () => {
    // No provider knows this id, so `[]` would mean "every model" — the exact
    // opposite of the restriction the admin asked for.
    const user = await createUser({
      username: "ivy",
      password: "pw",
      groupId: null,
      allowedModels: ["gone"],
    });

    expect(pruneUnknownModels(getDb())).toBe(0);
    expect((await getUserById(user.id))!.allowedModels).toEqual(["gone"]);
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
