import { describe, it, expect, vi, afterEach } from "vitest";
import { z } from "zod";
import { ApiError, defineRoute, errorResponse, fail, ok, readBody, zodFieldErrors } from "@/lib/http/api";
import { ApiClientError, apiFetch, type ApiResponseSnapshot } from "@/lib/client/api";
import {
  AdminSettingsUpdateSchema,
  AnnouncementCreateSchema,
  AnnouncementDtoSchema,
  AnnouncementUpdateSchema,
  ApiKeyCreateSchema,
  ApiKeyDtoSchema,
  ApiKeyToggleSchema,
  ApiKeyUpdateSchema,
  ApiKeyWithPlaintextSchema,
  DeleteUserFormSchema,
  GroupCreateSchema,
  GroupDefaultUpdateSchema,
  GroupUpdateSchema,
  ModelConfigBodySchema,
  PasswordResetResultSchema,
  ProviderCreateSchema,
  ProviderUpdateSchema,
  PublicAnnouncementDtoSchema,
  SearchProviderCreateSchema,
  SearchProviderTestSchema,
  SearchProviderUpdateSchema,
  SearchSettingsUpdateSchema,
  UserCreateSchema,
  UserDtoSchema,
  UserUpdateSchema,
} from "@/lib/api/contracts/admin";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

describe("internal API envelope", () => {
  it("wraps success data", async () => {
    const res = ok({ value: 1 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, data: { value: 1 } });
    expect(res.headers.get("Cache-Control")).toBe("no-store");

    const withWarnings = ok({ provider: { id: "p" } }, undefined, { warnings: ["check this"] });
    expect(await withWarnings.json()).toEqual({
      ok: true,
      data: { provider: { id: "p" } },
      warnings: ["check this"],
    });
  });

  it("does not let extra fields override the success envelope", async () => {
    const res = ok({ value: 1 }, undefined, {
      ok: false,
      data: { tampered: true },
      warnings: ["still here"],
    });
    expect(await res.json()).toEqual({
      ok: true,
      data: { value: 1 },
      warnings: ["still here"],
    });
  });

  it("limits skipAuthLookup to public routes", () => {
    expect(() =>
      defineRoute({
        auth: "user",
        skipAuthLookup: true,
        handler: async () => ok({}),
      }),
    ).toThrow(/public/);
    expect(() =>
      defineRoute({
        auth: "public",
        skipAuthLookup: true,
        handler: async () => ok({}),
      }),
    ).not.toThrow();
  });

  it("wraps failures with code, message and optional field errors", async () => {
    const res = fail("validation_failed", "Bad input", 400, { fieldErrors: { name: ["required"] } });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      ok: false,
      error: { code: "validation_failed", message: "Bad input", fieldErrors: { name: ["required"] } },
    });
  });

  it("maps Zod issues to field errors and standard validation code", async () => {
    const schema = z.object({ name: z.string().min(1, "name required") });
    const payload = new Request("http://localhost/api/x", { method: "POST", body: JSON.stringify({ name: "" }) });
    await expect(readBody(payload, schema)).rejects.toMatchObject({
      code: "validation_failed",
      status: 400,
      fieldErrors: { name: ["name required"] },
    });
    expect(zodFieldErrors(schema.safeParse({ name: "" }).error!)).toEqual({ name: ["name required"] });
  });

  it("keeps known errors actionable and hides unknown exception text", async () => {
    const known = errorResponse(new ApiError("forbidden", "Admin required", 403));
    expect(known.status).toBe(403);
    expect(await known.json()).toEqual({ ok: false, error: { code: "forbidden", message: "Admin required" } });

    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const unknown = errorResponse(new Error("sqlite: secret path"));
    expect(spy).toHaveBeenCalledWith("[api] unhandled error");
    expect(JSON.stringify(spy.mock.calls)).not.toContain("sqlite");
    spy.mockRestore();
    const body = await unknown.json();
    expect(unknown.status).toBe(500);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).not.toContain("sqlite");
  });

  it("can preserve legacy bad_request wording while returning fieldErrors", async () => {
    const schema = z.object({ name: z.string().min(1, "name required") });
    await expect(
      readBody(
        new Request("http://localhost/api/x", { method: "POST", body: JSON.stringify({ name: "" }) }),
        schema,
        { badJsonMessage: "Invalid JSON", badRequestMessage: (error) => error.issues[0]?.message ?? "invalid" },
      ),
    ).rejects.toMatchObject({
      code: "bad_request",
      message: "name required",
      status: 400,
      fieldErrors: { name: ["name required"] },
    });
    await expect(
      readBody(
        new Request("http://localhost/api/x", { method: "POST", body: "{" }),
        schema,
        { badJsonMessage: "Invalid JSON" },
      ),
    ).rejects.toMatchObject({ code: "bad_json", message: "Invalid JSON", status: 400 });
  });
});

describe("client apiFetch", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns data from the success envelope", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, data: { id: "a" } }), { status: 200 }),
    ));
    await expect(apiFetch<{ id: string }>("/api/example")).resolves.toEqual({ id: "a" });
  });

  it("reports the real status, headers and parsed body to onResponse", async () => {
    const snapshots: ApiResponseSnapshot[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: true, data: { id: "a" } }), {
          status: 201,
          headers: { "x-trace": "trace-1", "content-type": "application/json" },
        }),
      ),
    );

    await expect(
      apiFetch<{ id: string }>("/api/example", {
        onResponse: (response) => snapshots.push(response),
      }),
    ).resolves.toEqual({ id: "a" });
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({
      status: 201,
      headers: expect.objectContaining({ "x-trace": "trace-1" }),
      body: { ok: true, data: { id: "a" } },
    });
  });

  it("reports failure responses to onResponse before throwing ApiClientError", async () => {
    const snapshots: ApiResponseSnapshot[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ ok: false, error: { code: "validation_failed", message: "Bad", fieldErrors: { name: ["required"] } } }),
          {
            status: 400,
            headers: { "x-trace": "trace-2", "content-type": "application/json" },
          },
        ),
      ),
    );

    await expect(
      apiFetch("/api/example", {
        method: "POST",
        body: {},
        onResponse: (response) => snapshots.push(response),
      }),
    ).rejects.toBeInstanceOf(ApiClientError);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).toMatchObject({
      status: 400,
      headers: expect.objectContaining({ "x-trace": "trace-2" }),
      body: {
        ok: false,
        error: { code: "validation_failed", message: "Bad", fieldErrors: { name: ["required"] } },
      },
    });
  });

  it("can return the untouched Response with its stream methods", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response("data: ok\n\n", {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        }),
      ),
    );

    const response = await apiFetch<Response>("/api/stream", { rawResponse: true });
    expect(response).toBeInstanceOf(Response);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(response.body).not.toBeNull();
    await expect(response.text()).resolves.toBe("data: ok\n\n");
  });

  it("throws ApiClientError with code and fieldErrors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(
        JSON.stringify({ ok: false, error: { code: "validation_failed", message: "Bad", fieldErrors: { name: ["required"] } } }),
        { status: 400 },
      ),
    ));
    let caught: unknown;
    try {
      await apiFetch("/api/example", { method: "POST", body: {} });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ApiClientError);
    expect(caught).toMatchObject({
      status: 400,
      code: "validation_failed",
      fieldErrors: { name: ["required"] },
    });
  });
});

describe("route inventory after unification", () => {
  const root = process.cwd();
  const route = (...parts: string[]) => join(root, "src", "app", "api", ...parts, "route.ts");

  it("uses the canonical /api/me namespace instead of /api/user", () => {
    expect(existsSync(route("me", "keys"))).toBe(true);
    expect(existsSync(route("me", "profile"))).toBe(true);
    expect(existsSync(route("me", "search-test"))).toBe(true);
    expect(existsSync(route("user"))).toBe(false);
    expect(existsSync(route("admin", "search", "test"))).toBe(false);
  });

  it("keeps probes and auth endpoints on their canonical names", () => {
    expect(existsSync(route("probes", "chat"))).toBe(true);
    expect(existsSync(route("probes", "media"))).toBe(true);
    expect(existsSync(route("probes", "search"))).toBe(true);
    expect(existsSync(route("probes", "raw"))).toBe(true);
    expect(existsSync(route("probes", "upstream"))).toBe(true);
    expect(existsSync(route("auth", "password"))).toBe(true);
    expect(existsSync(route("auth", "change-password"))).toBe(false);
    expect(existsSync(route("admin", "search", "settings"))).toBe(true);
  });

  it("leaves the external gateway surfaces untouched", () => {
    expect(existsSync(route("v1", "chat", "completions"))).toBe(true);
    expect(existsSync(route("v1", "responses"))).toBe(true);
    expect(existsSync(route("anthropic", "v1", "messages"))).toBe(true);
    expect(existsSync(route("v1beta", "models"))).toBe(true);
  });

  it("provider probe routes answer with the shared envelope", () => {
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    const testRoute = readFileSync(route("admin", "providers", "[id]", "test"), "utf-8");
    const modelsRoute = readFileSync(route("admin", "providers", "[id]", "models"), "utf-8");
    expect(testRoute).toContain("defineRoute");
    expect(testRoute).toContain("return ok({");
    expect(modelsRoute).toContain("defineRoute");
    expect(modelsRoute).toContain("return ok({");
  });
});

describe("admin group API contracts", () => {
  it("preserves null, empty-array and omitted scope values on create and update", () => {
    const created = GroupCreateSchema.parse({
      name: "  Team  ",
      description: null,
      allowedModels: null,
      allowedSearchProviders: [],
    });
    expect(created).toEqual({
      name: "Team",
      description: null,
      allowedModels: null,
      allowedSearchProviders: [],
    });
    expect(created).not.toHaveProperty("allowedPlans");

    const omitted = GroupCreateSchema.parse({ name: "No scope" });
    expect(omitted).not.toHaveProperty("allowedModels");
    expect(omitted).not.toHaveProperty("allowedSearchProviders");
    expect(omitted).not.toHaveProperty("allowedPlans");

    const patch = GroupUpdateSchema.parse({
      allowedModels: null,
      allowedSearchProviders: [],
    });
    expect(patch).toEqual({
      allowedModels: null,
      allowedSearchProviders: [],
    });
    expect(patch).not.toHaveProperty("name");
    expect(patch).not.toHaveProperty("allowedPlans");
    expect(GroupUpdateSchema.parse({})).toEqual({});
  });

  it("validates names and keeps the default group id nullable", () => {
    expect(GroupCreateSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(GroupUpdateSchema.safeParse({ name: "" }).success).toBe(false);
    expect(GroupDefaultUpdateSchema.parse({ groupId: null })).toEqual({ groupId: null });
    expect(GroupDefaultUpdateSchema.parse({ groupId: "group-1" })).toEqual({ groupId: "group-1" });
    expect(GroupDefaultUpdateSchema.safeParse({}).success).toBe(false);
    expect(GroupDefaultUpdateSchema.safeParse({ groupId: 1 }).success).toBe(false);
  });

  it("routes every admin group handler through the shared envelope helpers", () => {
    const groupRoute = (...parts: string[]) =>
      readFileSync(join(process.cwd(), "src", "app", "api", "admin", "groups", ...parts), "utf-8");

    for (const source of [
      groupRoute("route.ts"),
      groupRoute("[id]", "route.ts"),
      groupRoute("default", "route.ts"),
    ]) {
      expect(source).toContain("defineRoute");
      expect(source).toContain("ok(");
      expect(source).toContain("fail(");
      expect(source).toContain('auth: "admin"');
      expect(source).toContain("adminAnonymousForbidden: true");
      expect(source).not.toContain("NextResponse");
      expect(source).not.toContain("getCurrentUser");
    }
  });
});

describe("admin API key contracts", () => {
  it("keeps create, update and toggle input schemas aligned with security validation", () => {
    const created = ApiKeyCreateSchema.parse({
      userId: "user-1",
      label: "key-1",
      expiresAt: null,
      allowedModels: ["model-1"],
    });
    expect(created).toEqual({
      userId: "user-1",
      label: "key-1",
      expiresAt: null,
      allowedModels: ["model-1"],
    });
    expect(ApiKeyCreateSchema.parse({ userId: "user-1", label: "key-1" })).toEqual({
      userId: "user-1",
      label: "key-1",
    });

    expect(ApiKeyUpdateSchema.safeParse({ quotaLimit: 10 }).success).toBe(false);
    expect(
      ApiKeyUpdateSchema.parse({ label: "  keep spaces  ", enabled: false }),
    ).toEqual({ label: "  keep spaces  ", enabled: false });
    expect(ApiKeyToggleSchema.parse({ enabled: true, forceDisabled: false })).toEqual({
      enabled: true,
      forceDisabled: false,
    });
    expect(ApiKeyToggleSchema.parse({ enabled: true, ignored: "value" })).toEqual({
      enabled: true,
    });
  });

  it("defines a secret-free DTO and exposes plaintext only in the create wrapper", () => {
    const key = {
      id: "key-1",
      userId: "user-1",
      label: "key-1",
      expiresAt: null,
      forceDisabled: false,
      enabled: true,
      allowedModels: ["model-1"],
      planId: null,
      createdAt: "2026-12-31T00:00:00.000Z",
      lastUsedAt: null,
    };
    const secretFields = {
      keyHash: "sha256-secret",
      keyPrefix: "sk-relay-XXXX...abcd",
      plainKey: "sk-relay-full-secret",
    };

    const dto = ApiKeyDtoSchema.parse({ ...key, ...secretFields });
    expect(dto).toEqual(key);
    expect(dto).not.toHaveProperty("keyHash");
    expect(dto).not.toHaveProperty("keyPrefix");
    expect(dto).not.toHaveProperty("plainKey");

    const created = ApiKeyWithPlaintextSchema.parse({
      key: { ...key, ...secretFields },
      plainKey: secretFields.plainKey,
    });
    expect(created).toEqual({ key, plainKey: secretFields.plainKey });
  });

  it("routes every admin API key handler through the shared envelope helpers", () => {
    const keyRoute = (...parts: string[]) =>
      readFileSync(join(process.cwd(), "src", "app", "api", "admin", "keys", ...parts), "utf-8");
    const createSource = keyRoute("route.ts");
    const itemSource = keyRoute("[id]", "route.ts");
    const toggleSource = keyRoute("[id]", "toggle", "route.ts");

    for (const source of [createSource, itemSource, toggleSource]) {
      expect(source).toContain("defineRoute");
      expect(source).toContain("ok(");
      expect(source).toContain('auth: "admin"');
      expect(source).toContain("adminAnonymousForbidden: true");
      expect(source).not.toContain("NextResponse");
      expect(source).not.toContain("getCurrentUser");
    }
    expect(createSource).toContain("readBody");
    expect(itemSource).toContain("fail(");
    expect(toggleSource).toContain("fail(");

    expect(createSource).toContain("plainKey");
    expect(itemSource).not.toContain("plainKey");
    expect(toggleSource).not.toContain("plainKey");
  });
});

describe("admin user contracts", () => {
  it("keeps user create/update allocation fields and null versus [] semantics", () => {
    const created = UserCreateSchema.parse({
      username: "new-user",
      password: "pw",
      role: "admin",
      displayName: "New User",
      groupId: null,
      quotaType: "tokens",
      quotaLimit: 100,
      maxActiveKeys: 3,
      allowedModels: null,
      allowedSearchProviders: [],
    });
    expect(created).toEqual({
      username: "new-user",
      password: "pw",
      role: "admin",
      displayName: "New User",
      groupId: null,
      quotaType: "tokens",
      quotaLimit: 100,
      maxActiveKeys: 3,
      allowedModels: null,
      allowedSearchProviders: [],
    });
    expect(created).not.toHaveProperty("allowedPlans");

    const updated = UserUpdateSchema.parse({
      allowedModels: null,
      allowedSearchProviders: [],
      groupId: null,
      quotaLimit: 5,
      ignored: "value",
    });
    expect(updated).toEqual({
      allowedModels: null,
      allowedSearchProviders: [],
      groupId: null,
      quotaLimit: 5,
    });
    expect(UserCreateSchema.safeParse({ username: "ab" }).success).toBe(false);
    expect(UserUpdateSchema.safeParse({ role: "owner" }).success).toBe(false);
  });

  it("matches database display-name and password boundaries", () => {
    const blankCreate = UserCreateSchema.parse({ username: "copyqa", displayName: "" });
    expect(blankCreate.displayName).toBeUndefined();
    const spacesCreate = UserCreateSchema.parse({ username: "copyqa", displayName: "   " });
    expect(spacesCreate.displayName).toBeUndefined();
    expect(UserCreateSchema.parse({ username: "copyqa", displayName: "  Ada  " }).displayName).toBe("Ada");

    const longName = UserCreateSchema.safeParse({ username: "copyqa", displayName: "x".repeat(65) });
    expect(longName.success).toBe(false);
    expect(zodFieldErrors(longName.error!)).toEqual({
      displayName: ["Display name must be 64 characters or fewer"],
    });
    const emptyPassword = UserCreateSchema.safeParse({ username: "copyqa", password: "" });
    expect(emptyPassword.success).toBe(false);
    expect(zodFieldErrors(emptyPassword.error!)).toEqual({
      password: ["Password is required"],
    });
    const longPassword = UserCreateSchema.safeParse({ username: "copyqa", password: "x".repeat(1025) });
    expect(longPassword.success).toBe(false);
    expect(zodFieldErrors(longPassword.error!)).toEqual({
      password: ["Password must be 1024 characters or fewer"],
    });

    const blankUpdate = UserUpdateSchema.safeParse({ displayName: "   " });
    expect(blankUpdate.success).toBe(false);
    expect(zodFieldErrors(blankUpdate.error!)).toEqual({
      displayName: ["Display name is required"],
    });
    const longUpdate = UserUpdateSchema.safeParse({ displayName: "x".repeat(65) });
    expect(longUpdate.success).toBe(false);
    expect(zodFieldErrors(longUpdate.error!)).toEqual({
      displayName: ["Display name must be 64 characters or fewer"],
    });
    expect(UserUpdateSchema.parse({ displayName: "  Ada  " }).displayName).toBe("Ada");
  });

  it("defines a password-free user DTO, delete-form token and reset response", () => {
    const user = {
      id: "user-1",
      username: "alice",
      role: "user",
      displayName: "Alice",
      timezone: "shanghai",
      createdAt: "2026-12-31T00:00:00.000Z",
      updatedAt: "2026-12-31T00:00:00.000Z",
      lastLoginAt: null,
      quotaType: "credits",
      quotaLimit: 100,
      quotaUsed: 10,
      maxActiveKeys: 2,
      allowedModels: null,
      allowedSearchProviders: [],
      allowedPlans: ["plan-1"],
      groupId: null,
    };
    const dto = UserDtoSchema.parse({ ...user, passwordHash: "$2b$12$secret" });
    expect(dto).toEqual(user);
    expect(dto).not.toHaveProperty("passwordHash");

    expect(DeleteUserFormSchema.parse({ userId: "user-1" })).toEqual({ userId: "user-1" });
    expect(DeleteUserFormSchema.safeParse({ userId: "" }).success).toBe(false);
    expect(
      PasswordResetResultSchema.parse({
        userId: "user-1",
        generatedPassword: "generated-password",
      }),
    ).toEqual({ userId: "user-1", generatedPassword: "generated-password" });
    expect(
      PasswordResetResultSchema.safeParse({ userId: "user-1", generatedPassword: "" }).success,
    ).toBe(false);
  });

  it("routes admin user handlers through the shared helpers while preserving form redirects", () => {
    const userRoute = (...parts: string[]) =>
      readFileSync(join(process.cwd(), "src", "app", "api", "admin", "users", ...parts), "utf-8");
    const listSource = userRoute("route.ts");
    const itemSource = userRoute("[id]", "route.ts");
    const resetSource = userRoute("[id]", "reset-password", "route.ts");
    const deleteFormSource = userRoute("[id]", "delete-form", "route.ts");

    for (const source of [listSource, itemSource, resetSource]) {
      expect(source).toContain("defineRoute");
      expect(source).toContain("ok(");
      expect(source).toContain("fail(");
      expect(source).toContain('auth: "admin"');
      expect(source).toContain("adminAnonymousForbidden: true");
      expect(source).not.toContain("NextResponse");
      expect(source).not.toContain("getCurrentUser");
    }
    expect(listSource).toContain("UserDtoSchema");
    expect(itemSource).toContain("UserDtoSchema");
    expect(resetSource).toContain("PasswordResetResultSchema");

    expect(deleteFormSource).toContain("defineRoute");
    expect(deleteFormSource).toContain('auth: "admin"');
    expect(deleteFormSource).toContain("flashRedirect");
    expect(deleteFormSource).toContain("DeleteUserFormSchema");
    expect(deleteFormSource).toContain("res.status === 401 || res.status === 403");
    expect(deleteFormSource).not.toContain("NextResponse");
    expect(deleteFormSource).not.toContain("getCurrentUser");
  });
});

describe("admin announcement contracts", () => {
  it("keeps strict input schemas, timestamp rules and merge semantics", () => {
    const created = AnnouncementCreateSchema.parse({
      title: "  Maintenance  ",
      body: "  At 20:00  ",
      level: "warning",
      pinned: true,
      startsAt: "",
      endsAt: null,
    });
    expect(created).toEqual({
      title: "Maintenance",
      body: "At 20:00",
      level: "warning",
      pinned: true,
      startsAt: "",
      endsAt: null,
    });
    expect(
      AnnouncementUpdateSchema.parse({ enabled: false, startsAt: "2026-11-18T20:49" }),
    ).toEqual({ enabled: false, startsAt: "2026-11-18T20:49" });
    expect(AnnouncementUpdateSchema.parse({})).toEqual({});

    expect(AnnouncementCreateSchema.safeParse({ title: "", body: "B" }).success).toBe(false);
    expect(
      AnnouncementCreateSchema.safeParse({ title: "T", body: "B", startAt: "2026-01-01" })
        .success,
    ).toBe(false);
    expect(
      AnnouncementUpdateSchema.safeParse({ title: "T", body: "B", unknown: true }).success,
    ).toBe(false);
    expect(
      AnnouncementCreateSchema.safeParse({ title: "T", body: "B", endsAt: "tomorrow" }).success,
    ).toBe(false);
  });

  it("keeps the admin DTO full and the public DTO free of operator fields", () => {
    const record = {
      id: "ann-1",
      title: "Maintenance",
      body: "At 20:00",
      level: "warning",
      pinned: true,
      enabled: true,
      startsAt: null,
      endsAt: "2026-12-31T00:00:00.000Z",
      createdAt: "2026-12-31T00:00:00.000Z",
      updatedAt: "2026-12-31T00:00:00.000Z",
    };
    const adminDto = AnnouncementDtoSchema.parse({ ...record, extra: "ignored" });
    expect(adminDto).toEqual(record);
    expect(adminDto.enabled).toBe(true);
    expect(adminDto.updatedAt).toBe(record.updatedAt);

    const publicDto = PublicAnnouncementDtoSchema.parse({
      ...record,
      enabled: false,
      updatedAt: "secret",
    });
    expect(publicDto).toEqual({
      id: "ann-1",
      title: "Maintenance",
      body: "At 20:00",
      level: "warning",
      pinned: true,
      startsAt: null,
      endsAt: "2026-12-31T00:00:00.000Z",
      createdAt: "2026-12-31T00:00:00.000Z",
    });
    expect(publicDto).not.toHaveProperty("enabled");
    expect(publicDto).not.toHaveProperty("updatedAt");
  });

  it("routes admin announcement handlers through the shared helpers and keeps anonymous 403", () => {
    const announcementRoute = (...parts: string[]) =>
      readFileSync(join(process.cwd(), "src", "app", "api", "admin", "announcements", ...parts), "utf-8");
    const listSource = announcementRoute("route.ts");
    const itemSource = announcementRoute("[id]", "route.ts");

    for (const source of [listSource, itemSource]) {
      expect(source).toContain("defineRoute");
      expect(source).toContain("ok(");
      expect(source).toContain("fail(");
      expect(source).toContain('auth: "admin"');
      expect(source).toContain("adminAnonymousForbidden: true");
      expect(source).not.toContain("keepAnonymousForbidden");
      expect(source).not.toContain("NextResponse");
      expect(source).not.toContain("getCurrentUser");
    }

    const publicSource = readFileSync(
      join(process.cwd(), "src", "app", "api", "announcements", "route.ts"),
      "utf-8",
    );
    expect(publicSource).toContain("listActiveAnnouncements");
    expect(publicSource).toContain("toPublicAnnouncement");
  });
});

describe("remaining admin contracts", () => {
  it("validates provider and model-config request shapes", () => {
    const provider = ProviderCreateSchema.parse({
      name: "P",
      kind: "openai",
      apiKey: "secret",
      modelConfigs: {
        m: { upstreamId: "u", clientId: "m", cachedInputCost: 0 },
      },
      protocolMode: "preset",
      upstreamDialects: ["chat"],
    });
    expect(provider).toMatchObject({
      name: "P",
      protocolMode: "preset",
      upstreamDialects: ["chat"],
    });
    expect(ProviderUpdateSchema.safeParse({ unknown: true }).success).toBe(false);

    expect(
      ModelConfigBodySchema.parse({
        models: [{ providerId: "p", clientId: "m", upstreamId: "u", cachedInputCost: null }],
        notes: { m: { note: "hello" } },
      }),
    ).toMatchObject({ models: [{ cachedInputCost: null }], notes: { m: { note: "hello" } } });
    expect(ModelConfigBodySchema.safeParse({ models: [], extra: true }).success).toBe(false);
  });

  it("validates search and settings request shapes", () => {
    expect(SearchSettingsUpdateSchema.safeParse({}).success).toBe(false);
    expect(SearchSettingsUpdateSchema.parse({ defaultServiceId: null })).toEqual({
      defaultServiceId: null,
    });
    expect(
      SearchProviderCreateSchema.safeParse({ name: "S", kind: "searxng", unknown: true }).success,
    ).toBe(false);
    expect(SearchProviderUpdateSchema.parse({ serviceId: "" })).toEqual({ serviceId: "" });
    expect(SearchProviderTestSchema.parse({ query: "  docs  " })).toEqual({ query: "docs" });
    expect(
      AdminSettingsUpdateSchema.parse({ publicUrl: "", siteIcons: [], docPages: [] }),
    ).toEqual({ publicUrl: "", siteIcons: [], docPages: [] });
    expect(
      AdminSettingsUpdateSchema.safeParse({
        docPages: [
          { id: "same", title: "A", body: "" },
          { id: "same", title: "B", body: "" },
        ],
      }).success,
    ).toBe(false);
  });

  it("keeps every admin route on the shared envelope and legacy anonymous 403", () => {
    const root = join(process.cwd(), "src", "app", "api", "admin");
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = join(dir, entry.name);
        return entry.isDirectory() ? walk(full) : entry.name === "route.ts" ? [full] : [];
      });

    for (const file of walk(root)) {
      const source = readFileSync(file, "utf-8");
      if (source.includes('export { GET, POST } from "@/app/api/admin/plans/route"') ||
          source.includes('export { GET, PATCH, DELETE } from "@/app/api/admin/plans/[id]/route"')) {
        continue;
      }
      expect(source, `${file} bypasses defineRoute`).toContain("defineRoute");
      expect(source, `${file} writes its own response`).not.toContain("NextResponse");
      expect(source, `${file} reads the session itself`).not.toContain("getCurrentUser");
      expect(source, `${file} parses JSON by hand`).not.toContain("req.json");
      expect(source, `${file} changed legacy anonymous status`).toContain("adminAnonymousForbidden: true");
      if (!source.includes("flashRedirect")) {
        expect(source, `${file} does not use ok`).toContain("ok(");
      }
      if (file.includes("media-providers")) {
        expect(source, `${file} dropped spec warnings`).toContain("specWarnings");
      }
    }
  });
});
