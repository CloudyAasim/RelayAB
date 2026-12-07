/**
 * tests/integration/admin-group-routes.test.ts
 *
 * HTTP behaviour of the group endpoints and of assigning a group while
 * creating an account. The repository semantics are covered in
 * tests/unit/user-groups.test.ts; this file is about the wire: status codes,
 * error codes, and the three-state `groupId` (absent = default, null = none,
 * id = that group).
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

let currentStore: import("@/lib/auth/session").InMemoryCookieStore | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => currentStore,
}));

import { __resetDbForTest } from "@/lib/db/sqlite";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";
import { createUser, getUserById } from "@/lib/db/users";
import { createGroup, getDefaultGroupId, setDefaultGroupId } from "@/lib/db/groups";

async function loginAs(
  store: InMemoryCookieStore,
  userId: string,
  username: string,
  role: "admin" | "user",
): Promise<void> {
  const session = await getSessionFromStore(store);
  session.userId = userId;
  session.username = username;
  session.role = role;
  await session.save();
}

async function loginAdmin(): Promise<void> {
  const admin = await createUser({
    username: "admin",
    password: "pw",
    role: "admin",
    groupId: null,
  });
  const store = new InMemoryCookieStore();
  await loginAs(store, admin.id, "admin", "admin");
  currentStore = store;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

beforeEach(() => {
  __resetDbForTest();
  currentStore = null;
});

describe("POST /api/admin/groups", () => {
  it("creates a group for an admin", async () => {
    await loginAdmin();
    const { POST } = await import("@/app/api/admin/groups/route");

    const res = await POST(
      new Request("http://localhost/api/admin/groups", {
        ...json({
          name: "Team",
          description: "Shared limits",
          quotaLimit: 500,
          allowedModels: ["m-1"],
        }),
        method: "POST",
      }),
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.group.name).toBe("Team");
    expect(body.data.group.quotaLimit).toBe(500);
    expect(body.data.group.allowedModels).toEqual(["m-1"]);
    expect(body.data.group.memberCount).toBe(0);
  });

  it("refuses a non-admin", async () => {
    const user = await createUser({ username: "plain", password: "pw", groupId: null });
    const store = new InMemoryCookieStore();
    await loginAs(store, user.id, "plain", "user");
    currentStore = store;

    const { POST } = await import("@/app/api/admin/groups/route");
    const res = await POST(
      new Request("http://localhost/api/admin/groups", {
        ...json({ name: "Team" }),
        method: "POST",
      }),
    );

    expect(res.status).toBe(403);
  });

  it("maps a taken name to 409 name_conflict", async () => {
    await loginAdmin();
    await createGroup({ name: "Team" });
    const { POST } = await import("@/app/api/admin/groups/route");

    const res = await POST(
      new Request("http://localhost/api/admin/groups", {
        ...json({ name: "Team" }),
        method: "POST",
      }),
    );

    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe("name_conflict");
  });
});

describe("PATCH/DELETE /api/admin/groups/[id]", () => {
  it("propagates an edit to the members", async () => {
    await loginAdmin();
    const group = await createGroup({ name: "Team", quotaLimit: 100 });
    const member = await createUser({
      username: "member",
      password: "pw",
      groupId: group.id,
    });

    const { PATCH } = await import("@/app/api/admin/groups/[id]/route");
    const res = await PATCH(
      new Request(`http://localhost/api/admin/groups/${group.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quotaLimit: 900, allowedModels: ["new"] }),
      }),
      { params: Promise.resolve({ id: group.id }) },
    );

    expect(res.status).toBe(200);
    const after = await getUserById(member.id);
    expect(after!.quotaLimit).toBe(900);
    expect(after!.allowedModels).toEqual(["new"]);
  });

  it("deletes a group and leaves its member ungrouped with the old policy", async () => {
    await loginAdmin();
    const group = await createGroup({ name: "Team", quotaLimit: 50 });
    const member = await createUser({
      username: "member",
      password: "pw",
      groupId: group.id,
    });

    const { DELETE } = await import("@/app/api/admin/groups/[id]/route");
    const res = await DELETE(
      new Request(`http://localhost/api/admin/groups/${group.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: group.id }) },
    );

    expect(res.status).toBe(200);
    const after = await getUserById(member.id);
    expect(after!.groupId).toBeNull();
    expect(after!.quotaLimit).toBe(50);
  });
});

describe("/api/admin/groups/default", () => {
  it("sets, reads and clears the default, and rejects an unknown id", async () => {
    await loginAdmin();
    const group = await createGroup({ name: "Starter" });
    const { GET, PUT } = await import("@/app/api/admin/groups/default/route");

    const putRequest = (groupId: string | null) =>
      new Request("http://localhost/api/admin/groups/default", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId }),
      });

    const missing = await PUT(putRequest("nope"));
    expect(missing.status).toBe(404);
    expect((await missing.json()).error.code).toBe("group_not_found");

    expect((await PUT(putRequest(group.id))).status).toBe(200);
    expect(await getDefaultGroupId()).toBe(group.id);

    const read = await GET();
    expect((await read.json()).data.defaultGroupId).toBe(group.id);

    expect((await PUT(putRequest(null))).status).toBe(200);
    expect(await getDefaultGroupId()).toBeNull();
  });
});

describe("POST /api/admin/users with groupId", () => {
  it("maps an unknown group to 404 group_not_found", async () => {
    await loginAdmin();
    const { POST } = await import("@/app/api/admin/users/route");

    const res = await POST(
      new Request("http://localhost/api/admin/users", {
        ...json({ username: "newbie", password: "pw", groupId: "nope" }),
        method: "POST",
      }),
    );

    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("group_not_found");
  });

  it("applies the default when groupId is omitted, and honours an explicit null", async () => {
    await loginAdmin();
    const group = await createGroup({ name: "Starter", quotaLimit: 400 });
    await setDefaultGroupId(group.id);
    const { POST } = await import("@/app/api/admin/users/route");

    const withDefault = await POST(
      new Request("http://localhost/api/admin/users", {
        ...json({ username: "defaulted", password: "pw" }),
        method: "POST",
      }),
    );
    expect(withDefault.status).toBe(200);
    const defaulted = (await withDefault.json()).data.user;
    expect(defaulted.groupId).toBe(group.id);
    expect(defaulted.quotaLimit).toBe(400);

    const ungrouped = await POST(
      new Request("http://localhost/api/admin/users", {
        ...json({ username: "loner", password: "pw", groupId: null }),
        method: "POST",
      }),
    );
    expect(ungrouped.status).toBe(200);
    expect((await ungrouped.json()).data.user.groupId).toBeNull();
  });
});
