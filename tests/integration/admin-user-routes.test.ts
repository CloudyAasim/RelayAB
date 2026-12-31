/**
 * HTTP contract tests for the admin user routes.
 *
 * These cover the password-free user DTO, one-time generated passwords,
 * group/allocation semantics, validation/error text and destructive actions.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

let currentStore: import("@/lib/auth/session").InMemoryCookieStore | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => currentStore,
}));

import { UserCreateSchema, UserUpdateSchema } from "@/lib/api/contracts/admin";
import { zodFieldErrors } from "@/lib/http/api";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";
import { createGroup } from "@/lib/db/groups";
import { createUser, getUserById, getUserByUsername, verifyUserCredentials } from "@/lib/db/users";
import { createApiKey, getApiKeyById } from "@/lib/db/keys";

async function loginAdmin(): Promise<string> {
  const admin = await createUser({
    username: "admin",
    password: "pw",
    role: "admin",
  });
  const store = new InMemoryCookieStore();
  const session = await getSessionFromStore(store);
  session.userId = admin.id;
  session.username = admin.username;
  session.role = admin.role;
  await session.save();
  currentStore = store;
  return admin.id;
}

const jsonRequest = (path: string, method: string, body: unknown): Request =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const paramsFor = (id: string) => ({ params: Promise.resolve({ id }) });

function expectPublicUser(user: Record<string, unknown>): void {
  expect(user).not.toHaveProperty("passwordHash");
  expect(user).not.toHaveProperty("generatedPassword");
}

beforeEach(() => {
  __resetDbForTest();
  currentStore = null;
});

describe("admin user routes", () => {
  it("returns generated passwords only from create/reset and never exposes password hashes", async () => {
    await loginAdmin();
    const { GET, POST } = await import("@/app/api/admin/users/route");

    const explicitRes = await POST(
      jsonRequest("/api/admin/users", "POST", {
        username: "explicit",
        password: "pw",
        displayName: "Explicit User",
        role: "user",
        quotaType: "tokens",
        quotaLimit: 500,
        maxActiveKeys: 3,
        allowedModels: null,
        allowedSearchProviders: [],
        allowedPlans: ["plan-1"],
        groupId: null,
      }),
    );
    expect(explicitRes.status).toBe(200);
    expect(explicitRes.headers.get("Cache-Control")).toBe("no-store");
    const explicitBody = await explicitRes.json();
    expect(explicitBody.data).not.toHaveProperty("generatedPassword");
    expectPublicUser(explicitBody.data.user);
    expect(explicitBody.data.user).toMatchObject({
      username: "explicit",
      displayName: "Explicit User",
      quotaType: "tokens",
      quotaLimit: 500,
      maxActiveKeys: 3,
      allowedModels: null,
      allowedSearchProviders: [],
      allowedPlans: ["plan-1"],
      groupId: null,
    });
    expect(await verifyUserCredentials("explicit", "pw")).not.toBeNull();

    const autoRes = await POST(
      jsonRequest("/api/admin/users", "POST", { username: "auto" }),
    );
    expect(autoRes.status).toBe(200);
    const autoBody = await autoRes.json();
    expect(autoBody.data.generatedPassword).toEqual(expect.any(String));
    expectPublicUser(autoBody.data.user);
    expect(
      await verifyUserCredentials("auto", autoBody.data.generatedPassword),
    ).not.toBeNull();

    const listRes = await GET(new Request("http://localhost/api/admin/users?q=auto"));
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.data).not.toHaveProperty("generatedPassword");
    expect(listBody.data.users).toHaveLength(1);
    expectPublicUser(listBody.data.users[0]);

    const { GET: getOne } = await import("@/app/api/admin/users/[id]/route");
    const oneRes = await getOne(
      new Request(`http://localhost/api/admin/users/${autoBody.data.user.id}`),
      paramsFor(autoBody.data.user.id),
    );
    expect(oneRes.status).toBe(200);
    const oneBody = await oneRes.json();
    expectPublicUser(oneBody.data.user);
    expect(oneBody.data).not.toHaveProperty("generatedPassword");
  });

  it("creates a passwordless user with a blank display name and returns the generated password once", async () => {
    await loginAdmin();
    const { GET, POST } = await import("@/app/api/admin/users/route");

    const res = await POST(
      jsonRequest("/api/admin/users", "POST", {
        username: "copyqa",
        displayName: "",
        role: "user",
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expectPublicUser(body.data.user);
    expect(body.data.user).toMatchObject({
      username: "copyqa",
      displayName: "copyqa",
      role: "user",
    });
    expect(body.data.generatedPassword).toEqual(expect.any(String));
    expect(await verifyUserCredentials("copyqa", body.data.generatedPassword)).not.toBeNull();

    const listRes = await GET(new Request("http://localhost/api/admin/users?q=copyqa"));
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.data.users).toHaveLength(1);
    expect(listBody.data.users[0].displayName).toBe("copyqa");
    expect(JSON.stringify(listBody)).not.toContain(body.data.generatedPassword);
    expectPublicUser(listBody.data.users[0]);
  });

  it("rejects overlong create fields with fieldErrors before writing", async () => {
    await loginAdmin();
    const { POST } = await import("@/app/api/admin/users/route");

    const longName = await POST(
      jsonRequest("/api/admin/users", "POST", {
        username: "longname",
        displayName: "x".repeat(65),
      }),
    );
    expect(longName.status).toBe(400);
    expect(await longName.json()).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "bad_request",
        fieldErrors: { displayName: ["Display name must be 64 characters or fewer"] },
      }),
    });
    expect(await getUserByUsername("longname")).toBeNull();

    const longPassword = await POST(
      jsonRequest("/api/admin/users", "POST", {
        username: "longpw",
        password: "x".repeat(1025),
      }),
    );
    expect(longPassword.status).toBe(400);
    expect(await longPassword.json()).toEqual({
      ok: false,
      error: expect.objectContaining({
        code: "bad_request",
        fieldErrors: { password: ["Password must be 1024 characters or fewer"] },
      }),
    });
    expect(await getUserByUsername("longpw")).toBeNull();
  });

  it("preserves create validation, conflict, group lookup and group allocation behavior", async () => {
    await loginAdmin();
    const { POST } = await import("@/app/api/admin/users/route");

    const malformed = await POST(
      new Request("http://localhost/api/admin/users", { method: "POST", body: "{" }),
    );
    expect(malformed.status).toBe(400);
    expect(malformed.headers.get("Cache-Control")).toBe("no-store");
    expect(await malformed.json()).toEqual({
      ok: false,
      error: { code: "bad_json", message: "Invalid JSON" },
    });

    const invalidInput = { username: "ab" };
    const invalid = await POST(jsonRequest("/api/admin/users", "POST", invalidInput));
    const expectedCreate = UserCreateSchema.safeParse(invalidInput).error!;
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({
      ok: false,
      error: {
        code: "bad_request",
        message: expectedCreate.message,
        fieldErrors: zodFieldErrors(expectedCreate),
      },
    });

    const group = await createGroup({
      name: "Team",
      allowedModels: ["group-model"],
      allowedSearchProviders: ["group-search"],
      allowedPlans: ["group-plan"],
    });
    const grouped = await POST(
      jsonRequest("/api/admin/users", "POST", {
        username: "grouped",
        password: "pw",
        groupId: group.id,
        quotaLimit: 77,
        allowedModels: ["ignored"],
        allowedSearchProviders: ["ignored"],
        allowedPlans: ["ignored"],
      }),
    );
    expect(grouped.status).toBe(200);
    const groupedUser = (await grouped.json()).data.user;
    expect(groupedUser.groupId).toBe(group.id);
    expect(groupedUser.allowedModels).toEqual(["group-model"]);
    expect(groupedUser.allowedSearchProviders).toEqual(["group-search"]);
    expect(groupedUser.allowedPlans).toEqual(["group-plan"]);
    expect(groupedUser.quotaLimit).toBe(77);

    const duplicate = await POST(
      jsonRequest("/api/admin/users", "POST", { username: "grouped", password: "pw" }),
    );
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toEqual({
      ok: false,
      error: { code: "username_conflict", message: "Username already exists: grouped" },
    });

    const missingGroup = await POST(
      jsonRequest("/api/admin/users", "POST", {
        username: "missing-group",
        password: "pw",
        groupId: "nope",
      }),
    );
    expect(missingGroup.status).toBe(404);
    expect(await missingGroup.json()).toEqual({
      ok: false,
      error: { code: "group_not_found", message: "Group not found: nope" },
    });
  });

  it("preserves PATCH displayName, role, quota, group and scope behavior", async () => {
    await loginAdmin();
    const target = await createUser({ username: "target", password: "pw" });
    const group = await createGroup({
      name: "Team",
      allowedModels: ["group-model"],
      allowedSearchProviders: ["group-search"],
      allowedPlans: ["group-plan"],
    });
    const { PATCH } = await import("@/app/api/admin/users/[id]/route");

    const malformed = await PATCH(
      new Request(`http://localhost/api/admin/users/${target.id}`, {
        method: "PATCH",
        body: "{",
      }),
      paramsFor(target.id),
    );
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({
      ok: false,
      error: { code: "bad_json", message: "Invalid JSON" },
    });

    const invalidRole = { role: "owner" };
    const invalid = await PATCH(
      jsonRequest(`/api/admin/users/${target.id}`, "PATCH", invalidRole),
      paramsFor(target.id),
    );
    const expectedUpdate = UserUpdateSchema.safeParse(invalidRole).error!;
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({
      ok: false,
      error: {
        code: "bad_request",
        message: expectedUpdate.message,
        fieldErrors: zodFieldErrors(expectedUpdate),
      },
    });

    for (const displayName of ["   ", "a".repeat(65)]) {
      const expectedUpdate = UserUpdateSchema.safeParse({ displayName }).error!;
      const res = await PATCH(
        jsonRequest(`/api/admin/users/${target.id}`, "PATCH", { displayName }),
        paramsFor(target.id),
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        ok: false,
        error: {
          code: "bad_request",
          message: "displayName must be 1–64 characters after trimming",
          fieldErrors: zodFieldErrors(expectedUpdate),
        },
      });
    }

    expect((await getUserById(target.id))?.displayName).toBe("target");

    const missing = await PATCH(
      jsonRequest("/api/admin/users/nope", "PATCH", { displayName: "Valid" }),
      paramsFor("nope"),
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({
      ok: false,
      error: { code: "not_found", message: "User not found" },
    });

    const missingGroup = await PATCH(
      jsonRequest(`/api/admin/users/${target.id}`, "PATCH", { groupId: "nope" }),
      paramsFor(target.id),
    );
    expect(missingGroup.status).toBe(404);
    expect(await missingGroup.json()).toEqual({
      ok: false,
      error: { code: "group_not_found", message: "Group not found: nope" },
    });

    const updatedRes = await PATCH(
      jsonRequest(`/api/admin/users/${target.id}`, "PATCH", {
        displayName: "  Renamed  ",
        role: "admin",
        groupId: null,
        quotaType: "tokens",
        quotaLimit: 900,
        quotaUsed: 12,
        maxActiveKeys: 5,
        allowedModels: null,
        allowedSearchProviders: [],
        allowedPlans: ["plan-1"],
      }),
      paramsFor(target.id),
    );
    expect(updatedRes.status).toBe(200);
    const updated = (await updatedRes.json()).data.user;
    expectPublicUser(updated);
    expect(updated).toMatchObject({
      displayName: "Renamed",
      role: "admin",
      groupId: null,
      quotaType: "tokens",
      quotaLimit: 900,
      quotaUsed: 12,
      maxActiveKeys: 5,
      allowedModels: null,
      allowedSearchProviders: [],
      allowedPlans: ["plan-1"],
    });

    const groupedRes = await PATCH(
      jsonRequest(`/api/admin/users/${target.id}`, "PATCH", {
        groupId: group.id,
        allowedModels: ["ignored"],
        quotaLimit: 55,
      }),
      paramsFor(target.id),
    );
    expect(groupedRes.status).toBe(200);
    const grouped = (await groupedRes.json()).data.user;
    expect(grouped.groupId).toBe(group.id);
    expect(grouped.allowedModels).toEqual(["group-model"]);
    expect(grouped.allowedSearchProviders).toEqual(["group-search"]);
    expect(grouped.allowedPlans).toEqual(["group-plan"]);
    expect(grouped.quotaLimit).toBe(55);
    expect(grouped.displayName).toBe("Renamed");
  });

  it("deletes users and their keys while preserving self-delete and not-found errors", async () => {
    const adminId = await loginAdmin();
    const target = await createUser({ username: "target", password: "pw" });
    const firstKey = await createApiKey({ userId: target.id, label: "one" });
    const secondKey = await createApiKey({ userId: target.id, label: "two" });
    const { DELETE } = await import("@/app/api/admin/users/[id]/route");

    const missing = await DELETE(
      new Request("http://localhost/api/admin/users/nope", { method: "DELETE" }),
      paramsFor("nope"),
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({
      ok: false,
      error: { code: "not_found", message: "User not found" },
    });

    const selfDelete = await DELETE(
      new Request(`http://localhost/api/admin/users/${adminId}`, { method: "DELETE" }),
      paramsFor(adminId),
    );
    expect(selfDelete.status).toBe(400);
    expect(await selfDelete.json()).toEqual({
      ok: false,
      error: { code: "self_delete", message: "Cannot delete your own account" },
    });

    const deleted = await DELETE(
      new Request(`http://localhost/api/admin/users/${target.id}`, { method: "DELETE" }),
      paramsFor(target.id),
    );
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({
      ok: true,
      data: { deletedUserId: target.id, keysRemoved: 2 },
    });
    expect(await getUserById(target.id)).toBeNull();
    expect(await getApiKeyById(firstKey.key.id)).toBeNull();
    expect(await getApiKeyById(secondKey.key.id)).toBeNull();
  });

  it("returns a generated password once from reset-password and preserves not-found behavior", async () => {
    await loginAdmin();
    const target = await createUser({ username: "target", password: "pw" });
    const { POST } = await import("@/app/api/admin/users/[id]/reset-password/route");

    const missing = await POST(
      new Request("http://localhost/api/admin/users/nope/reset-password", { method: "POST" }),
      paramsFor("nope"),
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({
      ok: false,
      error: { code: "not_found", message: "User not found" },
    });

    const res = await POST(
      new Request(`http://localhost/api/admin/users/${target.id}/reset-password`, {
        method: "POST",
      }),
      paramsFor(target.id),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      data: {
        userId: target.id,
        generatedPassword: expect.any(String),
      },
    });
    expect(body.data).not.toHaveProperty("passwordHash");
    expect(await verifyUserCredentials("target", body.data.generatedPassword)).not.toBeNull();
  });

});
