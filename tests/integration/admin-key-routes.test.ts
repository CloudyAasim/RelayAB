/**
 * HTTP contract tests for the admin API-key routes.
 *
 * They pin the security boundary as well as the wire shape: plaintext is
 * returned only by POST /api/admin/keys, every later response is the
 * secret-free DTO, and validation/error messages remain actionable.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

let currentStore: import("@/lib/auth/session").InMemoryCookieStore | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => currentStore,
}));

import { ApiKeyCreateSchema, ApiKeyToggleSchema, ApiKeyUpdateSchema } from "@/lib/api/contracts/admin";
import { zodFieldErrors } from "@/lib/http/api";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";
import { createUser } from "@/lib/db/users";
import { createApiKey, getApiKeyById } from "@/lib/db/keys";

async function loginAdmin(): Promise<void> {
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
}

const paramsFor = (id: string) => ({ params: Promise.resolve({ id }) });

const jsonRequest = (path: string, method: string, body: unknown): Request =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

function expectMaskedKeyDto(key: Record<string, unknown>): void {
  expect(key).not.toHaveProperty("plainKey");
  expect(key).not.toHaveProperty("keyHash");
  expect(key).not.toHaveProperty("keyPrefix");
}

beforeEach(() => {
  __resetDbForTest();
  currentStore = null;
});

describe("admin API key routes", () => {
  it("returns plaintext only on create and uses the masked DTO everywhere else", async () => {
    await loginAdmin();
    const owner = await createUser({ username: "owner", password: "pw" });
    const { GET, POST } = await import("@/app/api/admin/keys/route");

    const createRes = await POST(
      jsonRequest("/api/admin/keys", "POST", {
        userId: owner.id,
        label: "first",
        expiresAt: null,
        allowedModels: ["m-1"],
      }),
    );
    expect(createRes.status).toBe(200);
    expect(createRes.headers.get("Cache-Control")).toBe("no-store");
    const createBody = await createRes.json();
    expect(createBody.data.plainKey).toMatch(/^sk-relay-/);
    expectMaskedKeyDto(createBody.data.key);
    expect(createBody.data.key).toMatchObject({
      userId: owner.id,
      label: "first",
      expiresAt: null,
      allowedModels: ["m-1"],
      enabled: true,
      forceDisabled: false,
      planId: null,
    });
    const keyId = createBody.data.key.id;

    const listRes = await GET(
      new Request(`http://localhost/api/admin/keys?userId=${owner.id}`),
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.data).not.toHaveProperty("plainKey");
    expect(listBody.data.keys).toHaveLength(1);
    expect(listBody.data.keys[0].id).toBe(keyId);
    expectMaskedKeyDto(listBody.data.keys[0]);

    const { GET: getOne, PATCH, DELETE } = await import("@/app/api/admin/keys/[id]/route");
    const oneRes = await getOne(
      new Request(`http://localhost/api/admin/keys/${keyId}`),
      paramsFor(keyId),
    );
    expect(oneRes.status).toBe(200);
    const oneBody = await oneRes.json();
    expect(oneBody.data).not.toHaveProperty("plainKey");
    expectMaskedKeyDto(oneBody.data.key);

    const patchRes = await PATCH(
      jsonRequest(`/api/admin/keys/${keyId}`, "PATCH", { label: "  renamed  " }),
      paramsFor(keyId),
    );
    expect(patchRes.status).toBe(200);
    const patchBody = await patchRes.json();
    expect(patchBody.data).not.toHaveProperty("plainKey");
    expect(patchBody.data.key.label).toBe("renamed");
    expectMaskedKeyDto(patchBody.data.key);

    const { POST: toggle } = await import("@/app/api/admin/keys/[id]/toggle/route");
    const toggleRes = await toggle(
      jsonRequest(`/api/admin/keys/${keyId}/toggle`, "POST", { enabled: false }),
      paramsFor(keyId),
    );
    expect(toggleRes.status).toBe(200);
    const toggleBody = await toggleRes.json();
    expect(toggleBody.data).not.toHaveProperty("plainKey");
    expect(toggleBody.data.key.enabled).toBe(false);
    expectMaskedKeyDto(toggleBody.data.key);

    const deleteRes = await DELETE(
      new Request(`http://localhost/api/admin/keys/${keyId}`, { method: "DELETE" }),
      paramsFor(keyId),
    );
    expect(deleteRes.status).toBe(200);
    expect(await deleteRes.json()).toEqual({ ok: true, data: { deletedKeyId: keyId } });
    expect(await getApiKeyById(keyId)).toBeNull();

    const goneRes = await getOne(
      new Request(`http://localhost/api/admin/keys/${keyId}`),
      paramsFor(keyId),
    );
    expect(goneRes.status).toBe(404);
    expect(await goneRes.json()).toEqual({
      ok: false,
      error: { code: "not_found", message: "API key not found" },
    });
  });

  it("preserves create validation codes and full Zod messages", async () => {
    await loginAdmin();
    const { POST } = await import("@/app/api/admin/keys/route");

    const malformed = await POST(
      new Request("http://localhost/api/admin/keys", { method: "POST", body: "{" }),
    );
    expect(malformed.status).toBe(400);
    expect(malformed.headers.get("Cache-Control")).toBe("no-store");
    expect(await malformed.json()).toEqual({
      ok: false,
      error: { code: "bad_json", message: "Invalid JSON" },
    });

    const invalidInput = { userId: "missing", label: "" };
    const invalid = await POST(jsonRequest("/api/admin/keys", "POST", invalidInput));
    const expected = ApiKeyCreateSchema.safeParse(invalidInput).error!;
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({
      ok: false,
      error: {
        code: "bad_request",
        message: expected.message,
        fieldErrors: zodFieldErrors(expected),
      },
    });
    expect(expected.message).toContain("label");
  });

  it("keeps PATCH strict validation, label checks and error messages", async () => {
    await loginAdmin();
    const owner = await createUser({ username: "owner", password: "pw" });
    const { key } = await createApiKey({ userId: owner.id, label: "original" });
    const { PATCH } = await import("@/app/api/admin/keys/[id]/route");

    const retired = { quotaLimit: 10 };
    const retiredRes = await PATCH(
      jsonRequest(`/api/admin/keys/${key.id}`, "PATCH", retired),
      paramsFor(key.id),
    );
    const expectedUpdate = ApiKeyUpdateSchema.safeParse(retired).error!;
    expect(retiredRes.status).toBe(400);
    expect(await retiredRes.json()).toEqual({
      ok: false,
      error: {
        code: "bad_request",
        message: expectedUpdate.message,
        fieldErrors: zodFieldErrors(expectedUpdate),
      },
    });

    for (const label of ["   ", "a".repeat(65)]) {
      const res = await PATCH(
        jsonRequest(`/api/admin/keys/${key.id}`, "PATCH", { label }),
        paramsFor(key.id),
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        ok: false,
        error: {
          code: "bad_request",
          message: "label must be 1–64 characters after trimming",
        },
      });
    }

    const malformed = await PATCH(
      new Request(`http://localhost/api/admin/keys/${key.id}`, {
        method: "PATCH",
        body: "{",
      }),
      paramsFor(key.id),
    );
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({
      ok: false,
      error: { code: "bad_json", message: "Invalid JSON" },
    });

    const missing = await PATCH(
      jsonRequest("/api/admin/keys/nope", "PATCH", { label: "valid" }),
      paramsFor("nope"),
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({
      ok: false,
      error: { code: "not_found", message: "API key not found" },
    });
  });

  it("keeps toggle validation and not-found responses intact", async () => {
    await loginAdmin();
    const owner = await createUser({ username: "owner", password: "pw" });
    const { key } = await createApiKey({ userId: owner.id, label: "toggle" });
    const { POST } = await import("@/app/api/admin/keys/[id]/toggle/route");

    const malformed = await POST(
      new Request(`http://localhost/api/admin/keys/${key.id}/toggle`, {
        method: "POST",
        body: "{",
      }),
      paramsFor(key.id),
    );
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({
      ok: false,
      error: { code: "bad_json", message: "Invalid JSON" },
    });

    const wrongType = await POST(
      jsonRequest(`/api/admin/keys/${key.id}/toggle`, "POST", { enabled: "no" }),
      paramsFor(key.id),
    );
    const expectedToggle = ApiKeyToggleSchema.safeParse({ enabled: "no" }).error!;
    expect(wrongType.status).toBe(400);
    expect(await wrongType.json()).toEqual({
      ok: false,
      error: {
        code: "bad_request",
        message: "Invalid request body",
        fieldErrors: zodFieldErrors(expectedToggle),
      },
    });

    const empty = await POST(
      jsonRequest(`/api/admin/keys/${key.id}/toggle`, "POST", {}),
      paramsFor(key.id),
    );
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({
      ok: false,
      error: {
        code: "bad_request",
        message: "At least one of enabled or forceDisabled is required",
      },
    });

    const missing = await POST(
      jsonRequest("/api/admin/keys/nope/toggle", "POST", { forceDisabled: true }),
      paramsFor("nope"),
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({
      ok: false,
      error: { code: "not_found", message: "API key not found" },
    });

    const valid = await POST(
      jsonRequest(`/api/admin/keys/${key.id}/toggle`, "POST", { forceDisabled: true }),
      paramsFor(key.id),
    );
    expect(valid.status).toBe(200);
    const validBody = await valid.json();
    expect(validBody.data.key.forceDisabled).toBe(true);
    expectMaskedKeyDto(validBody.data.key);
  });
});
