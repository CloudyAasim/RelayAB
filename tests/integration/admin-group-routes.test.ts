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
          description: "Shared access",
          allowedModels: ["m-1"],
          allowedSearchProviders: ["s-1"],
          allowedPlans: ["p-1"],
        }),
        method: "POST",
      }),
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.group.name).toBe("Team");
    expect(body.data.group.allowedModels).toEqual(["m-1"]);
    expect(body.data.group.allowedSearchProviders).toEqual(["s-1"]);
    expect(body.data.group.allowedPlans).toEqual(["p-1"]);
    expect(body.data.group.memberCount).toBe(0);
    // Quota and the key cap are account resources; the group never carries them.
    expect(body.data.group).not.toHaveProperty("quotaLimit");
    expect(body.data.group).not.toHaveProperty("maxActiveKeys");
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
    expect(await res.json()).toEqual({
      ok: false,
      error: { code: "forbidden", message: "Admin required" },
    });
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
  it("propagates a scope edit to the members without touching quota", async () => {
    await loginAdmin();
    const group = await createGroup({ name: "Team", allowedModels: ["old"] });
    const member = await createUser({
      username: "member",
      password: "pw",
      groupId: group.id,
      quotaLimit: 100,
      maxActiveKeys: 1,
    });

    const { PATCH } = await import("@/app/api/admin/groups/[id]/route");
    const res = await PATCH(
      new Request(`http://localhost/api/admin/groups/${group.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowedModels: ["new"], allowedSearchProviders: ["s"] }),
      }),
      { params: Promise.resolve({ id: group.id }) },
    );

    expect(res.status).toBe(200);
    const after = await getUserById(member.id);
    expect(after!.allowedModels).toEqual(["new"]);
    expect(after!.allowedSearchProviders).toEqual(["s"]);
    expect(after!.quotaLimit).toBe(100);
    expect(after!.maxActiveKeys).toBe(1);
  });

  it("deletes a group and leaves its member ungrouped with the old scope", async () => {
    await loginAdmin();
    const group = await createGroup({ name: "Team", allowedModels: ["a"] });
    const member = await createUser({
      username: "member",
      password: "pw",
      groupId: group.id,
      quotaLimit: 50,
    });

    const { DELETE } = await import("@/app/api/admin/groups/[id]/route");
    const res = await DELETE(
      new Request(`http://localhost/api/admin/groups/${group.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: group.id }) },
    );

    expect(res.status).toBe(200);
    const after = await getUserById(member.id);
    expect(after!.groupId).toBeNull();
    expect(after!.allowedModels).toEqual(["a"]);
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
    expect(await missing.json()).toEqual({
      ok: false,
      error: { code: "group_not_found", message: "Group not found: nope" },
    });

    expect((await PUT(putRequest(group.id))).status).toBe(200);
    expect(await getDefaultGroupId()).toBe(group.id);

    const read = await GET(new Request("http://localhost/api/admin/groups/default"));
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
    const group = await createGroup({ name: "Starter", allowedModels: ["m-1"] });
    await setDefaultGroupId(group.id);
    const { POST } = await import("@/app/api/admin/users/route");

    const withDefault = await POST(
      new Request("http://localhost/api/admin/users", {
        ...json({ username: "defaulted", password: "pw", quotaLimit: 400 }),
        method: "POST",
      }),
    );
    expect(withDefault.status).toBe(200);
    const defaulted = (await withDefault.json()).data.user;
    expect(defaulted.groupId).toBe(group.id);
    expect(defaulted.allowedModels).toEqual(["m-1"]);
    // Quota comes from the request, not from the group.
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

describe("admin group route contract", () => {
  it("lists groups with member counts and the shared no-store envelope", async () => {
    await loginAdmin();
    const team = await createGroup({ name: "Team" });
    await createGroup({ name: "Empty" });
    await createUser({ username: "member", password: "pw", groupId: team.id });

    const { GET } = await import("@/app/api/admin/groups/route");
    const res = await GET(new Request("http://localhost/api/admin/groups"));

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.groups.find((group: { id: string }) => group.id === team.id).memberCount).toBe(1);
    expect(body.data.groups.find((group: { name: string }) => group.name === "Empty").memberCount).toBe(0);
  });

  it("keeps null, [] and omitted create scope semantics on the wire", async () => {
    await loginAdmin();
    const { POST } = await import("@/app/api/admin/groups/route");
    const post = (body: unknown) =>
      POST(
        new Request("http://localhost/api/admin/groups", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      );

    const explicit = await post({
      name: "Explicit",
      allowedModels: null,
      allowedSearchProviders: [],
    });
    expect(explicit.status).toBe(200);
    const explicitGroup = (await explicit.json()).data.group;
    expect(explicitGroup.allowedModels).toBeNull();
    expect(explicitGroup.allowedSearchProviders).toEqual([]);
    expect(explicitGroup.allowedPlans).toEqual([]);

    const omitted = await post({ name: "Omitted" });
    expect(omitted.status).toBe(200);
    const omittedGroup = (await omitted.json()).data.group;
    expect(omittedGroup.allowedModels).toEqual([]);
    expect(omittedGroup.allowedSearchProviders).toEqual([]);
    expect(omittedGroup.allowedPlans).toEqual([]);
  });

  it("preserves bad_json and bad_request codes with actionable validation text", async () => {
    await loginAdmin();
    const { POST } = await import("@/app/api/admin/groups/route");

    const malformed = await POST(
      new Request("http://localhost/api/admin/groups", { method: "POST", body: "{" }),
    );
    expect(malformed.status).toBe(400);
    expect(malformed.headers.get("Cache-Control")).toBe("no-store");
    expect(await malformed.json()).toEqual({
      ok: false,
      error: { code: "bad_json", message: "Invalid JSON body" },
    });

    const invalid = await POST(
      new Request("http://localhost/api/admin/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "   " }),
      }),
    );
    expect(invalid.status).toBe(400);
    const body = await invalid.json();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("bad_request");
    expect(body.error.message).toContain("at least 1");
  });

  it("keeps null and [] as deliberate PATCH values while absent scope fields stay unchanged", async () => {
    await loginAdmin();
    const group = await createGroup({
      name: "Team",
      allowedModels: ["m-1"],
      allowedSearchProviders: ["s-1"],
      allowedPlans: ["p-1"],
    });
    const { PATCH } = await import("@/app/api/admin/groups/[id]/route");

    const res = await PATCH(
      new Request(`http://localhost/api/admin/groups/${group.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowedModels: null, allowedSearchProviders: [] }),
      }),
      { params: Promise.resolve({ id: group.id }) },
    );

    expect(res.status).toBe(200);
    const updated = (await res.json()).data.group;
    expect(updated.allowedModels).toBeNull();
    expect(updated.allowedSearchProviders).toEqual([]);
    expect(updated.allowedPlans).toEqual(["p-1"]);
    expect(updated.memberCount).toBe(0);
  });

  it("keeps not_found, name_conflict and PATCH validation responses actionable", async () => {
    await loginAdmin();
    const first = await createGroup({ name: "First" });
    const second = await createGroup({ name: "Second" });
    const { GET, PATCH, DELETE } = await import("@/app/api/admin/groups/[id]/route");
    const params = (id: string) => ({ params: Promise.resolve({ id }) });

    const missingGet = await GET(new Request("http://localhost/api/admin/groups/nope"), params("nope"));
    expect(missingGet.status).toBe(404);
    expect(await missingGet.json()).toEqual({
      ok: false,
      error: { code: "not_found", message: "Group not found" },
    });

    const missingDelete = await DELETE(
      new Request("http://localhost/api/admin/groups/nope", { method: "DELETE" }),
      params("nope"),
    );
    expect(missingDelete.status).toBe(404);
    expect((await missingDelete.json()).error.code).toBe("not_found");

    const malformed = await PATCH(
      new Request(`http://localhost/api/admin/groups/${first.id}`, { method: "PATCH", body: "{" }),
      params(first.id),
    );
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({
      ok: false,
      error: { code: "bad_json", message: "Invalid JSON body" },
    });

    const invalid = await PATCH(
      new Request(`http://localhost/api/admin/groups/${first.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "   " }),
      }),
      params(first.id),
    );
    expect(invalid.status).toBe(400);
    const invalidBody = await invalid.json();
    expect(invalidBody.error.code).toBe("bad_request");
    expect(invalidBody.error.message).toContain("at least 1");

    const missingPatch = await PATCH(
      new Request("http://localhost/api/admin/groups/nope", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Valid" }),
      }),
      params("nope"),
    );
    expect(missingPatch.status).toBe(404);
    expect((await missingPatch.json()).error.code).toBe("not_found");

    const conflict = await PATCH(
      new Request(`http://localhost/api/admin/groups/${second.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "First" }),
      }),
      params(second.id),
    );
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toEqual({
      ok: false,
      error: { code: "name_conflict", message: "Group name already exists: First" },
    });
  });

  it("keeps default-group body validation codes and actionable messages", async () => {
    await loginAdmin();
    const { PUT } = await import("@/app/api/admin/groups/default/route");

    const malformed = await PUT(
      new Request("http://localhost/api/admin/groups/default", { method: "PUT", body: "{" }),
    );
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({
      ok: false,
      error: { code: "bad_json", message: "Invalid JSON body" },
    });

    const missingKey = await PUT(
      new Request("http://localhost/api/admin/groups/default", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(missingKey.status).toBe(400);
    const missingBody = await missingKey.json();
    expect(missingBody.error.code).toBe("bad_request");
    expect(missingBody.error.message).toContain("Required");

    const wrongType = await PUT(
      new Request("http://localhost/api/admin/groups/default", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupId: 1 }),
      }),
    );
    expect(wrongType.status).toBe(400);
    const wrongTypeBody = await wrongType.json();
    expect(wrongTypeBody.error.code).toBe("bad_request");
    expect(wrongTypeBody.error.message).toContain("Expected string");
  });
});
