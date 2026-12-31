/**
 * Covers the gaps found while auditing documented-but-missing endpoints and
 * editing paths: single-resource GETs, user key narrowing, role edits,
 * clearable setting overrides and resetting a search service id.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

let currentStore: import("@/lib/auth/session").InMemoryCookieStore | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => currentStore,
}));

import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser, getUserById } from "@/lib/db/users";
import { createApiKey, getApiKeyById } from "@/lib/db/keys";
import { createProvider } from "@/lib/db/providers";
import { createSearchProvider } from "@/lib/db/search-providers";
import { getSettings, updateSettings } from "@/lib/db/settings";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";

async function loginAs(
  store: InMemoryCookieStore,
  userId: string,
  username: string,
  role: "admin" | "user",
): Promise<void> {
  const s = await getSessionFromStore(store);
  s.userId = userId;
  s.username = username;
  s.role = role;
  await s.save();
}

async function adminSession(): Promise<{ adminId: string; store: InMemoryCookieStore }> {
  const admin = (await createUser({ username: "audit-admin", password: "pw", role: "admin" }))!;
  const store = new InMemoryCookieStore();
  await loginAs(store, admin.id, admin.username, "admin");
  currentStore = store;
  return { adminId: admin.id, store };
}

beforeEach(() => {
  __resetDbForTest();
  currentStore = null;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("documented single-resource GET endpoints", () => {
  it("GET /api/admin/users/[id] returns the public user", async () => {
    const { adminId } = await adminSession();
    const { GET } = await import("@/app/api/admin/users/[id]/route");
    const res = await GET(new Request("http://localhost/api/admin/users/x"), {
      params: Promise.resolve({ id: adminId }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.user.id).toBe(adminId);
    expect(body.data.user.passwordHash).toBeUndefined();
  });

  it("GET /api/admin/keys/[id] returns the key", async () => {
    const { adminId } = await adminSession();
    const created = await createApiKey({ userId: adminId, label: "k" });
    const { GET } = await import("@/app/api/admin/keys/[id]/route");
    const res = await GET(new Request("http://localhost/api/admin/keys/x"), {
      params: Promise.resolve({ id: created.key.id }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.key.id).toBe(created.key.id);
  });

  it("GET /api/admin/providers/[id] returns the public provider", async () => {
    await adminSession();
    const provider = await createProvider({
      name: "P",
      kind: "openai",
      baseUrl: "https://p.test/v1",
      apiKey: "sk-p",
    });
    const { GET } = await import("@/app/api/admin/providers/[id]/route");
    const res = await GET(new Request("http://localhost/api/admin/providers/x"), {
      params: Promise.resolve({ id: provider.id }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.provider.id).toBe(provider.id);
    expect(body.data.provider.encryptedApiKey).toBeUndefined();
  });

  it("GET /api/me/keys/[id] only returns the caller's own key", async () => {
    const owner = (await createUser({ username: "owner", password: "pw" }))!;
    const other = (await createUser({ username: "other", password: "pw" }))!;
    const mine = await createApiKey({ userId: owner.id, label: "mine" });
    const theirs = await createApiKey({ userId: other.id, label: "theirs" });
    const store = new InMemoryCookieStore();
    await loginAs(store, owner.id, owner.username, "user");
    currentStore = store;

    const { GET } = await import("@/app/api/me/keys/[id]/route");
    const ok = await GET(new Request("http://localhost/api/me/keys/x"), {
      params: Promise.resolve({ id: mine.key.id }),
    });
    expect(ok.status).toBe(200);
    const denied = await GET(new Request("http://localhost/api/me/keys/x"), {
      params: Promise.resolve({ id: theirs.key.id }),
    });
    expect(denied.status).toBe(403);
  });

  it("GET /api/me/profile returns the signed-in account", async () => {
    const me = (await createUser({ username: "profile-me", password: "pw" }))!;
    const store = new InMemoryCookieStore();
    await loginAs(store, me.id, me.username, "user");
    currentStore = store;

    const { GET } = await import("@/app/api/me/profile/route");
    const res = await GET(new Request("http://localhost/api/me/profile"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.user.username).toBe("profile-me");
    expect(body.data.user.passwordHash).toBeUndefined();
  });
});

describe("key and user editing gaps", () => {
  it("GET /api/admin/keys applies enabledOnly together with userId", async () => {
    const { adminId } = await adminSession();
    await createApiKey({ userId: adminId, label: "enabled" });
    const disabled = await createApiKey({ userId: adminId, label: "disabled" });
    await import("@/lib/db/keys").then(({ updateApiKey }) =>
      updateApiKey(disabled.key.id, { enabled: false }),
    );

    const { GET } = await import("@/app/api/admin/keys/route");
    const res = await GET(
      new Request(`http://localhost/api/admin/keys?userId=${adminId}&enabledOnly=true`),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.keys.map((k: { label: string }) => k.label)).toEqual(["enabled"]);
  });

  it("admin key PATCH rejects the retired quota fields", async () => {
    const { adminId } = await adminSession();
    const created = await createApiKey({ userId: adminId, label: "k" });
    const { PATCH } = await import("@/app/api/admin/keys/[id]/route");
    const res = await PATCH(
      new Request("http://localhost/api/admin/keys/x", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ quotaLimit: 10 }),
      }),
      { params: Promise.resolve({ id: created.key.id }) },
    );
    expect(res.status).toBe(400);
  });

  it("a user can narrow and later clear a key's allowed models", async () => {
    const owner = (await createUser({ username: "narrow", password: "pw" }))!;
    const created = await createApiKey({ userId: owner.id, label: "k" });
    const store = new InMemoryCookieStore();
    await loginAs(store, owner.id, owner.username, "user");
    currentStore = store;

    const { PATCH } = await import("@/app/api/me/keys/[id]/route");
    const narrow = await PATCH(
      new Request("http://localhost/api/me/keys/x", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ allowedModels: ["gpt-4o-mini"] }),
      }),
      { params: Promise.resolve({ id: created.key.id }) },
    );
    expect(narrow.status).toBe(200);
    expect((await getApiKeyById(created.key.id))!.allowedModels).toEqual(["gpt-4o-mini"]);

    const clear = await PATCH(
      new Request("http://localhost/api/me/keys/x", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ allowedModels: [] }),
      }),
      { params: Promise.resolve({ id: created.key.id }) },
    );
    expect(clear.status).toBe(200);
    expect((await getApiKeyById(created.key.id))!.allowedModels).toEqual([]);
  });

  it("GET /api/admin/users?q= filters by username or display name", async () => {
    const { adminId } = await adminSession();
    void adminId;
    await createUser({ username: "alice-q", password: "pw", displayName: "Alice Wonder" });
    await createUser({ username: "bob-q", password: "pw", displayName: "Bob Builder" });
    const { GET } = await import("@/app/api/admin/users/route");
    const byName = await GET(new Request("http://localhost/api/admin/users?q=alice"));
    expect(byName.status).toBe(200);
    const body = await byName.json();
    expect(body.data.users.map((u: { username: string }) => u.username)).toEqual(["alice-q"]);

    const byDisplay = await GET(new Request("http://localhost/api/admin/users?q=builder"));
    const body2 = await byDisplay.json();
    expect(body2.data.users.map((u: { username: string }) => u.username)).toEqual(["bob-q"]);
  });

  it("the test-media route accepts the music and translation capabilities", async () => {
    await adminSession();
    const { POST } = await import("@/app/api/assistant/test-media/route");
    const music = await POST(
      new Request("http://localhost/api/assistant/test-media", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ capability: "music.generate", model: "m", prompt: "p" }),
      }),
    );
    // Schema accepts it and it reaches the credential gate (409), not a 400.
    expect(music.status).toBe(409);
    const translate = await POST(
      new Request("http://localhost/api/assistant/test-media", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ capability: "audio.translate", model: "whisper-1" }),
      }),
    );
    const translateBody = await translate.json();
    expect(translate.status).toBe(400);
    expect(translateBody.error.code).toBe("invalid_request");
  });

  it("PATCH /api/admin/users/[id] can promote and demote a role", async () => {
    const { adminId } = await adminSession();
    const target = (await createUser({ username: "promoteme", password: "pw" }))!;
    const { PATCH } = await import("@/app/api/admin/users/[id]/route");
    const promote = await PATCH(
      new Request("http://localhost/api/admin/users/x", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: "admin" }),
      }),
      { params: Promise.resolve({ id: target.id }) },
    );
    expect(promote.status).toBe(200);
    expect((await getUserById(target.id))!.role).toBe("admin");

    const demote = await PATCH(
      new Request("http://localhost/api/admin/users/x", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: "user" }),
      }),
      { params: Promise.resolve({ id: target.id }) },
    );
    expect(demote.status).toBe(200);
    expect((await getUserById(target.id))!.role).toBe("user");
    expect(adminId).toBeTruthy();
  });
});

describe("clearable overrides", () => {
  it("PUT /api/admin/settings with an empty URL clears the stored override", async () => {
    await adminSession();
    await updateSettings({ publicUrl: "https://stored.example.com" });
    expect((await getSettings()).publicUrl).toBe("https://stored.example.com");

    const { PUT } = await import("@/app/api/admin/settings/route");
    const res = await PUT(
      new Request("http://localhost/api/admin/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ publicUrl: "" }),
      }),
    );
    expect(res.status).toBe(200);
    expect((await getSettings()).publicUrl).toBeUndefined();
  });

  it("PATCHing a search provider with a blank serviceId resets it from its name", async () => {
    await adminSession();
    const provider = await createSearchProvider({
      name: "My Search",
      kind: "searxng",
      baseUrl: "https://searx.test",
      creditsPerCall: 1,
      serviceId: "custom-name",
    });
    const { PATCH } = await import("@/app/api/admin/search-providers/[id]/route");
    const res = await PATCH(
      new Request("http://localhost/api/admin/search-providers/x", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ serviceId: "" }),
      }),
      { params: Promise.resolve({ id: provider.id }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.provider.serviceId).toBe("my-search");
  });
});

describe("UI exposes the previously unreachable fields", () => {
  const read = (path: string) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("node:fs").readFileSync(path, "utf-8") as string;
  };

  it("key create/edit dialogs expose per-key model narrowing", () => {
    const create = read("src/app/(user)/dashboard/CreateKeyButton.tsx");
    const userEdit = read("src/app/(user)/dashboard/UserKeyActions.tsx");
    const adminEdit = read("src/features/admin/keys/KeyActions.tsx");
    expect(create).toContain("allowedModels: narrowed");
    expect(create).toContain("admin.keys.create.allowedModels");
    expect(userEdit).toContain("allowedModels: allowedModels");
    expect(adminEdit).toContain("allowedModels: editModels");
    expect(adminEdit).toContain("dashboard.createKey.expiresAt");
  });

  it("user config exposes role and user creation handles generated passwords", () => {
    const config = read("src/features/admin/users/UserConfig.tsx");
    const create = read("src/features/admin/users/CreateUserButton.tsx");
    expect(config).toContain("role,");
    expect(config).toContain("admin.users.create.role");
    expect(create).toContain("generatedPassword");
    expect(create).toContain("admin.users.create.passwordOptional");
    expect(create).not.toContain("password, required");
  });

  it("settings form sends an empty string to clear an override", () => {
    const form = read("src/app/(admin)/admin/settings/SettingsForm.tsx");
    expect(form).toContain("url.trim()");
  });
});
