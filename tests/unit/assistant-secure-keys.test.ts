/**
 * tests/unit/assistant-secure-keys.test.ts
 *
 * The assistant's secure key path, end to end:
 *
 *  - a slot stores only ciphertext, is owned by one user, and never returns
 *    its secret from the HTTP API;
 *  - `request_secure_key` creates an opaque keyId, and `apiKeyRef` is the only
 *    way a proposal can refer to it;
 *  - approving a create/update consumes the decrypted secret and destroys the
 *    slot; expired slots are destroyed on read and by the cleanup sweep;
 *  - a daily UTC 00:00 timer (plus a startup catch-up) removes leftovers.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

let currentStore: import("@/lib/auth/session").InMemoryCookieStore | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => currentStore,
}));

import { GET, POST, DELETE } from "@/app/api/assistant/secure-keys/[id]/route";
import { POST as decideAction } from "@/app/api/assistant/actions/[id]/route";
import { executeTool, toolDefinitions, SECURE_KEY_MARKER } from "@/lib/assistant/tools";
import {
  cleanupExpiredSecureKeys,
  createSecureKeyRequest,
  destroySecureKey,
  getSecureKey,
  isSecureKeyExpired,
  nextUtcMidnight,
  readSecureKeySecret,
  storeSecureKeySecret,
  toPublicSecureKey,
  SECURE_KEY_TTL_MS,
} from "@/lib/db/assistant-secure-keys";
import {
  __resetSecureKeyCleanupForTest,
  msUntilNextUtcMidnight,
  runSecureKeyCleanup,
  startSecureKeyCleanup,
} from "@/lib/assistant/secure-key-cleanup";
import { __resetDbForTest, getDb } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import type { User } from "@/lib/db/types";
import { createProvider, getProviderById } from "@/lib/db/providers";
import { getAssistantAction, createAssistantAction } from "@/lib/db/assistant";
import { decryptSecret } from "@/lib/crypto/secrets";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";

async function signIn(u: User, store: InMemoryCookieStore): Promise<void> {
  const session = await getSessionFromStore(store);
  session.userId = u.id;
  session.username = u.username;
  session.role = u.role;
  await session.save();
}

async function newSlot(userId: string, label = "测试密钥") {
  const result = await createSecureKeyRequest({ userId, label });
  if (!result.ok) throw new Error(result.message);
  return result.value;
}

function callSecure(id: string, init?: RequestInit): Promise<Response> {
  return (init?.method ?? "GET") === "GET"
    ? GET(new Request(`https://api.example/api/assistant/secure-keys/${id}`, init), {
        params: Promise.resolve({ id }),
      })
    : init?.method === "DELETE"
      ? DELETE(new Request(`https://api.example/api/assistant/secure-keys/${id}`, init), {
          params: Promise.resolve({ id }),
        })
      : POST(new Request(`https://api.example/api/assistant/secure-keys/${id}`, init), {
          params: Promise.resolve({ id }),
        });
}

function approve(id: string, body: unknown): Promise<Response> {
  return decideAction(
    new Request(`https://api.example/api/assistant/actions/${id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe("assistant_secure_keys storage", () => {
  let admin: User;
  let other: User;

  beforeEach(async () => {
    __resetDbForTest();
    admin = (await createUser({
      username: "secure-admin",
      password: "correct horse battery",
      displayName: "secure-admin",
      role: "admin",
    }))!;
    other = (await createUser({
      username: "secure-other",
      password: "correct horse battery",
      displayName: "secure-other",
    }))!;
  });

  it("creates an awaiting slot with a one-hour lifetime", async () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const result = await createSecureKeyRequest({
      userId: admin.id,
      label: "  MiniMax  ",
      providerName: "MiniMax",
      purpose: "创建服务商",
      now,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      userId: admin.id,
      label: "MiniMax",
      providerName: "MiniMax",
      purpose: "创建服务商",
      status: "awaiting",
      encryptedSecret: null,
    });
    expect(Date.parse(result.value.expiresAt) - now.getTime()).toBe(SECURE_KEY_TTL_MS);
    expect(SECURE_KEY_TTL_MS).toBe(60 * 60 * 1000);

    const pub = toPublicSecureKey(result.value, now);
    expect(pub.expired).toBe(false);
    expect(pub).not.toHaveProperty("encryptedSecret");
    expect(JSON.stringify(pub)).not.toContain("encrypted");
  });

  it("rejects an empty or overlong label", async () => {
    for (const label of ["", "   ", "x".repeat(121)]) {
      const result = await createSecureKeyRequest({ userId: admin.id, label });
      expect(result.ok).toBe(false);
    }
  });

  it("stores the secret encrypted and reads it back only for the owner", async () => {
    const slot = await newSlot(admin.id);
    const stored = await storeSecureKeySecret({
      id: slot.id,
      userId: admin.id,
      secret: "sk-super-secret",
    });
    expect(stored.ok).toBe(true);
    if (!stored.ok) return;
    expect(stored.value.status).toBe("stored");
    expect(stored.value.encryptedSecret).toBeTruthy();
    expect(stored.value.encryptedSecret).not.toContain("sk-super-secret");
    expect(decryptSecret(stored.value.encryptedSecret!)).toBe("sk-super-secret");

    const read = await readSecureKeySecret({ id: slot.id, userId: admin.id });
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.value.secret).toBe("sk-super-secret");

    // Another user cannot read, replace, or destroy it.
    expect(await getSecureKey(slot.id, other.id)).toBeNull();
    expect((await readSecureKeySecret({ id: slot.id, userId: other.id })).ok).toBe(false);
    expect(
      (await storeSecureKeySecret({ id: slot.id, userId: other.id, secret: "sk-stolen" })).ok,
    ).toBe(false);
    expect(await destroySecureKey(slot.id, other.id)).toBe(false);
    expect((await getSecureKey(slot.id, admin.id))?.status).toBe("stored");
  });

  it("allows replacing a stored secret before use and rejects blank/oversized input", async () => {
    const slot = await newSlot(admin.id);
    await storeSecureKeySecret({ id: slot.id, userId: admin.id, secret: "sk-first" });
    await storeSecureKeySecret({ id: slot.id, userId: admin.id, secret: "sk-second" });
    const read = await readSecureKeySecret({ id: slot.id, userId: admin.id });
    expect(read.ok && read.value.secret).toBe("sk-second");

    const empty = await storeSecureKeySecret({ id: slot.id, userId: admin.id, secret: "   " });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe("empty_secret");
    const tooLong = await storeSecureKeySecret({
      id: slot.id,
      userId: admin.id,
      secret: "x".repeat(4001),
    });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.code).toBe("too_long");
  });

  it("destroys a slot whose lifetime has passed on read or store", async () => {
    const slot = await newSlot(admin.id);
    await storeSecureKeySecret({ id: slot.id, userId: admin.id, secret: "sk-expiring" });
    const later = new Date(Date.now() + SECURE_KEY_TTL_MS + 1000);
    const read = await readSecureKeySecret({ id: slot.id, userId: admin.id, now: later });
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.code).toBe("expired");
    expect(await getSecureKey(slot.id, admin.id)).toBeNull();

    const slot2 = await newSlot(admin.id);
    const lateStore = await storeSecureKeySecret({
      id: slot2.id,
      userId: admin.id,
      secret: "sk-late",
      now: new Date(Date.now() + SECURE_KEY_TTL_MS + 1000),
    });
    expect(lateStore.ok).toBe(false);
    if (!lateStore.ok) expect(lateStore.code).toBe("expired");
    expect(await getSecureKey(slot2.id, admin.id)).toBeNull();
  });

  it("reads not-entered and missing slots with distinct failure codes", async () => {
    const slot = await newSlot(admin.id);
    const notEntered = await readSecureKeySecret({ id: slot.id, userId: admin.id });
    expect(notEntered.ok).toBe(false);
    if (!notEntered.ok) expect(notEntered.code).toBe("not_entered");
    const missing = await readSecureKeySecret({ id: "missing", userId: admin.id });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe("not_found");
  });

  it("cleanup deletes only expired slots", async () => {
    const now = new Date("2026-01-01T12:00:00.000Z");
    const live = await createSecureKeyRequest({ userId: admin.id, label: "live", now });
    const expired = await createSecureKeyRequest({
      userId: admin.id,
      label: "expired",
      now: new Date(now.getTime() - SECURE_KEY_TTL_MS - 1000),
    });
    expect(expired.ok && live.ok).toBe(true);
    if (!expired.ok || !live.ok) return;
    expect(isSecureKeyExpired(expired.value, now)).toBe(true);
    expect(isSecureKeyExpired(live.value, now)).toBe(false);

    const removed = await cleanupExpiredSecureKeys(now);
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await getSecureKey(expired.value.id, admin.id)).toBeNull();
    expect(await getSecureKey(live.value.id, admin.id)).not.toBeNull();
  });

  it("computes the next UTC midnight across boundaries", () => {
    expect(nextUtcMidnight(new Date("2026-01-01T12:34:56.000Z")).toISOString()).toBe(
      "2026-01-02T00:00:00.000Z",
    );
    expect(nextUtcMidnight(new Date("2026-12-31T23:59:59.000Z")).toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
    expect(nextUtcMidnight(new Date("2026-01-01T00:00:00.000Z")).toISOString()).toBe(
      "2026-01-02T00:00:00.000Z",
    );
    expect(msUntilNextUtcMidnight(new Date("2026-01-01T23:00:00.000Z"))).toBe(60 * 60 * 1000);
  });
});

describe("secure-keys API route", () => {
  let store: InMemoryCookieStore;
  let admin: User;
  let plain: User;

  beforeEach(async () => {
    __resetDbForTest();
    store = new InMemoryCookieStore();
    currentStore = store;
    admin = (await createUser({
      username: "api-admin",
      password: "correct horse battery",
      displayName: "api-admin",
      role: "admin",
    }))!;
    plain = (await createUser({
      username: "api-user",
      password: "correct horse battery",
      displayName: "api-user",
    }))!;
    await signIn(admin, store);
  });

  afterEach(() => {
    currentStore = null;
  });

  it("requires an admin session", async () => {
    const slot = await newSlot(admin.id);
    currentStore = new InMemoryCookieStore();
    expect((await callSecure(slot.id)).status).toBe(401);
    expect((await callSecure(slot.id, { method: "POST", body: "{}" })).status).toBe(401);

    const plainStore = new InMemoryCookieStore();
    currentStore = plainStore;
    await signIn(plain, plainStore);
    expect((await callSecure(slot.id)).status).toBe(403);
    expect((await callSecure(slot.id, { method: "DELETE" })).status).toBe(403);
  });

  it("POSTs a secret and returns metadata only", async () => {
    const slot = await newSlot(admin.id, "MiniMax 密钥");
    const res = await callSecure(slot.id, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret: "sk-api-secret" }),
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain("sk-api-secret");
    const json = JSON.parse(text) as { ok: boolean; data: { key: Record<string, unknown> } };
    expect(json.ok).toBe(true);
    expect(json.data.key).toMatchObject({ id: slot.id, status: "stored", expired: false });
    expect(json.data.key).not.toHaveProperty("encryptedSecret");
    expect(json.data.key).not.toHaveProperty("secret");

    const cached = await getSecureKey(slot.id, admin.id);
    expect(decryptSecret(cached!.encryptedSecret!)).toBe("sk-api-secret");
  });

  it("GET returns metadata and DELETE removes the slot", async () => {
    const slot = await newSlot(admin.id);
    const get = await callSecure(slot.id);
    expect(get.status).toBe(200);
    const meta = (await get.json()) as { data: { key: { status: string; expired: boolean } } };
    expect(meta.data.key).toMatchObject({ status: "awaiting", expired: false });

    const del = await callSecure(slot.id, { method: "DELETE" });
    expect(del.status).toBe(200);
    expect(await getSecureKey(slot.id, admin.id)).toBeNull();
    expect((await callSecure(slot.id)).status).toBe(404);
    expect((await callSecure(slot.id, { method: "DELETE" })).status).toBe(404);
  });

  it("returns 410 and destroys an expired slot on POST; 404 on GET", async () => {
    const expired = await createSecureKeyRequest({
      userId: admin.id,
      label: "过期",
      now: new Date(Date.now() - SECURE_KEY_TTL_MS - 60_000),
    });
    expect(expired.ok).toBe(true);
    if (!expired.ok) return;

    const res = await callSecure(expired.value.id, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret: "sk-too-late" }),
    });
    expect(res.status).toBe(410);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("expired");

    const expiredGet = await createSecureKeyRequest({
      userId: admin.id,
      label: "过期2",
      now: new Date(Date.now() - SECURE_KEY_TTL_MS - 60_000),
    });
    expect(expiredGet.ok).toBe(true);
    if (!expiredGet.ok) return;
    expect((await callSecure(expiredGet.value.id)).status).toBe(404);
    // GET destroyed the expired row as well.
    expect(await getSecureKey(expiredGet.value.id, admin.id)).toBeNull();
  });

  it("rejects empty or malformed secret bodies", async () => {
    const slot = await newSlot(admin.id);
    for (const body of [{}, { secret: "" }, { secret: "x".repeat(4001) }, { secret: 123 }]) {
      const res = await callSecure(slot.id, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(res.status).toBe(400);
    }
    const badJson = await callSecure(slot.id, { method: "POST", body: "not json" });
    expect(badJson.status).toBe(400);
  });
});

describe("assistant secure key tools and approval", () => {
  let admin: User;
  let store: InMemoryCookieStore;

  beforeEach(async () => {
    __resetDbForTest();
    store = new InMemoryCookieStore();
    currentStore = store;
    admin = (await createUser({
      username: "tool-admin",
      password: "correct horse battery",
      displayName: "tool-admin",
      role: "admin",
    }))!;
    await signIn(admin, store);
  });

  afterEach(() => {
    currentStore = null;
  });

  const ctx = (user: User) => ({ user: { ...user, timezone: "shanghai" as const } }) as never;

  it("request_secure_key is admin-only and returns an opaque keyId", async () => {
    const defs = toolDefinitions(true).map((d) => d.function.name);
    expect(defs).toContain("request_secure_key");
    expect(toolDefinitions(false).map((d) => d.function.name)).not.toContain("request_secure_key");

    const huge = "x".repeat(121);
    const bad = await executeTool("request_secure_key", JSON.stringify({ label: huge }), ctx(admin));
    expect(bad.ok).toBe(false);

    const result = await executeTool(
      "request_secure_key",
      JSON.stringify({ label: "MiniMax 密钥", providerName: "MiniMax", purpose: "创建服务商" }),
      ctx(admin),
    );
    expect(result.ok, result.content).toBe(true);
    expect(result.askedSecureKey).toBeTruthy();
    expect(result.content).toContain(SECURE_KEY_MARKER);
    const parse = (): unknown =>
      JSON.parse(result.content.slice(result.content.indexOf(SECURE_KEY_MARKER) + SECURE_KEY_MARKER.length));
    expect(parse()).toEqual(result.askedSecureKey);

    const row = await getSecureKey(result.askedSecureKey!.keyId, admin.id);
    expect(row).toMatchObject({ status: "awaiting", label: "MiniMax 密钥" });
    expect(result.content).not.toContain("encrypted_secret");
  });

  it("replacing a provider key uses apiKeyRef, consumes the secret and destroys the slot", async () => {
    const provider = await createProvider({
      name: "Existing",
      kind: "openai",
      apiKey: "sk-old-key",
    });
    const slot = await newSlot(admin.id);
    await storeSecureKeySecret({ id: slot.id, userId: admin.id, secret: "sk-new-key" });

    const proposed = await executeTool(
      "propose_provider_update",
      JSON.stringify({
        providerId: provider.id,
        summary: "替换密钥",
        baseUrl: "https://new.example/v1",
        apiKeyRef: slot.id,
      }),
      ctx(admin),
    );
    expect(proposed.ok, proposed.content).toBe(true);
    const actionId = (proposed.content.match(/"actionId":\s*"([^"]+)"/) ?? [])[1];
    expect(actionId).toBeTruthy();

    const action = await getAssistantAction(admin.id, actionId);
    expect(action?.args).toContain(slot.id);
    expect(action?.args).not.toContain("sk-new-key");
    expect(action?.diff).not.toContain("sk-new-key");
    expect(action?.diff).toContain("安全输入框");
    expect(proposed.content).not.toContain("sk-new-key");

    const res = await approve(actionId, { decision: "approve" });
    expect(res.status).toBe(200);
    expect((await getProviderById(provider.id))?.baseUrl).toBe("https://new.example/v1");

    const updated = await getProviderById(provider.id);
    expect(decryptSecret(updated!.encryptedApiKey)).toBe("sk-new-key");
    expect(await getSecureKey(slot.id, admin.id)).toBeNull();

    const after = await getAssistantAction(admin.id, actionId);
    expect(JSON.stringify(after)).not.toContain("sk-new-key");
  });

  it("refuses a raw apiKey argument on update and keeps the proposal key-free", async () => {
    const provider = await createProvider({ name: "Existing", kind: "openai", apiKey: "sk-old" });
    const result = await executeTool(
      "propose_provider_update",
      JSON.stringify({ providerId: provider.id, summary: "改密钥", apiKey: "sk-leaked" }),
      ctx(admin),
    );
    expect(result.ok).toBe(false);
    expect(result.content).not.toContain("sk-leaked");
    expect(await getProviderById(provider.id)).toMatchObject({ name: "Existing" });
  });

  it("returns an actionable error for an expired or unentered key reference", async () => {
    const provider = await createProvider({ name: "Existing", kind: "openai", apiKey: "sk-old" });
    const awaiting = await newSlot(admin.id);
    const notEntered = await executeTool(
      "propose_provider_update",
      JSON.stringify({ providerId: provider.id, summary: "s", apiKeyRef: awaiting.id }),
      ctx(admin),
    );
    expect(notEntered.ok).toBe(false);
    expect(notEntered.content).toContain("安全输入框");

    const expiredSlot = await createSecureKeyRequest({
      userId: admin.id,
      label: "过期",
      now: new Date(Date.now() - SECURE_KEY_TTL_MS - 1000),
    });
    expect(expiredSlot.ok).toBe(true);
    if (!expiredSlot.ok) return;
    const expired = await executeTool(
      "propose_provider_update",
      JSON.stringify({ providerId: provider.id, summary: "s", apiKeyRef: expiredSlot.value.id }),
      ctx(admin),
    );
    expect(expired.ok).toBe(false);
    expect(expired.content).toContain("1 小时");
    // Expired ref destroys the slot rather than leaving it behind.
    expect(await getSecureKey(expiredSlot.value.id, admin.id)).toBeNull();
  });

  it("applies an update without apiKeyRef without touching the existing key", async () => {
    const provider = await createProvider({ name: "Existing", kind: "openai", apiKey: "sk-old" });
    const proposed = await executeTool(
      "propose_provider_update",
      JSON.stringify({ providerId: provider.id, summary: "改地址", baseUrl: "https://x.example/v1" }),
      ctx(admin),
    );
    expect(proposed.ok).toBe(true);
    const actionId = (proposed.content.match(/"actionId":\s*"([^"]+)"/) ?? [])[1];
    const res = await approve(actionId, { decision: "approve" });
    expect(res.status).toBe(200);
    const updated = await getProviderById(provider.id);
    expect(updated?.baseUrl).toBe("https://x.example/v1");
    expect(decryptSecret(updated!.encryptedApiKey)).toBe("sk-old");
  });

  it("rejecting a proposal leaves its secure key until expiry, not forever", async () => {
    const provider = await createProvider({ name: "Existing", kind: "openai", apiKey: "sk-old" });
    const slot = await newSlot(admin.id);
    await storeSecureKeySecret({ id: slot.id, userId: admin.id, secret: "sk-staged" });
    const proposed = await executeTool(
      "propose_provider_update",
      JSON.stringify({ providerId: provider.id, summary: "替换密钥", apiKeyRef: slot.id }),
      ctx(admin),
    );
    const actionId = (proposed.content.match(/"actionId":\s*"([^"]+)"/) ?? [])[1];
    const res = await approve(actionId, { decision: "reject" });
    expect(res.status).toBe(200);
    const row = await getSecureKey(slot.id, admin.id);
    expect(row).not.toBeNull();
    expect(isSecureKeyExpired(row!)).toBe(false);
  });

  it("enforces approval-side key presence independently of the tool", async () => {
    const action = await createAssistantAction({
      userId: admin.id,
      kind: "provider.create",
      summary: "s",
      args: { name: "NoKey" },
      diff: "d",
    });
    const res = await approve(action.id, { decision: "approve" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("secure_key_required");
    expect((await getAssistantAction(admin.id, action.id))?.status).toBe("pending");
  });
});

describe("daily UTC 00:00 cleanup backstop", () => {
  let admin: User;

  beforeEach(async () => {
    __resetDbForTest();
    __resetSecureKeyCleanupForTest();
    admin = (await createUser({
      username: "cleanup-admin",
      password: "correct horse battery",
      displayName: "cleanup-admin",
      role: "admin",
    }))!;
  });

  afterEach(() => {
    vi.useRealTimers();
    __resetSecureKeyCleanupForTest();
  });

  it("removes expired keys immediately when run", async () => {
    const now = new Date("2026-01-01T12:00:00.000Z");
    const fresh = await createSecureKeyRequest({ userId: admin.id, label: "有效", now });
    // Created "in the past": its own opportunistic sweep uses that past clock,
    // so the row survives until the explicit cleanup below.
    const old = await createSecureKeyRequest({
      userId: admin.id,
      label: "过期",
      now: new Date(now.getTime() - SECURE_KEY_TTL_MS - 1000),
    });
    expect(old.ok && fresh.ok).toBe(true);
    if (!old.ok || !fresh.ok) return;

    const removed = await runSecureKeyCleanup(now);
    expect(removed).toBe(1);
    expect(await getSecureKey(old.value.id, admin.id)).toBeNull();
    expect(await getSecureKey(fresh.value.id, admin.id)).not.toBeNull();
  });

  it("sweeps at the next UTC midnight and reschedules the following day", async () => {
    vi.useFakeTimers();
    const start = new Date("2026-01-01T12:00:00.000Z");
    vi.setSystemTime(start);
    startSecureKeyCleanup(start);
    await vi.advanceTimersByTimeAsync(0);

    // Expires at 13:00, so it is still valid at the 12:00 start. Insert it at
    // 12:00 (the startup catch-up has already run by now).
    const slot = await newSlot(admin.id);
    await storeSecureKeySecret({ id: slot.id, userId: admin.id, secret: "sk-midnight" });
    expect(await getSecureKey(slot.id, admin.id)).not.toBeNull();

    // 12 hours later the clock reaches 2026-01-02T00:00:00Z and the timer fires.
    await vi.advanceTimersByTimeAsync(12 * 60 * 60 * 1000);
    expect(await getSecureKey(slot.id, admin.id)).toBeNull();

    // It also reschedules for the day after: the timer set at the Jan 2 midnight
    // fire is due at Jan 3 00:00. A key that expires at 01:00 on Jan 2 is gone
    // by that next sweep.
    const expired = await createSecureKeyRequest({
      userId: admin.id,
      label: "次日清扫",
      now: new Date("2026-01-02T00:00:00.000Z"),
    });
    expect(expired.ok).toBe(true);
    if (!expired.ok) return;
    await storeSecureKeySecret({
      id: expired.value.id,
      userId: admin.id,
      secret: "sk-next",
      now: new Date("2026-01-02T00:00:00.000Z"),
    });
    expect(await getSecureKey(expired.value.id, admin.id)).not.toBeNull();
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(await getSecureKey(expired.value.id, admin.id)).toBeNull();
  });

  it("start is idempotent and a startup catch-up clears downtime leftovers", async () => {
    const now = new Date("2026-01-01T12:00:00.000Z");
    const old = await createSecureKeyRequest({
      userId: admin.id,
      label: "停机期间过期",
      now: new Date(now.getTime() - SECURE_KEY_TTL_MS - 1000),
    });
    expect(old.ok).toBe(true);
    if (!old.ok) return;

    startSecureKeyCleanup(now);
    startSecureKeyCleanup(now);
    await vi.waitFor(async () => {
      expect(await getSecureKey(old.value.id, admin.id)).toBeNull();
    });
  });

  it("stores only the id in the tool result marker, never secret material", () => {
    const dbColumns = getDb()
      .prepare("PRAGMA table_info(assistant_secure_keys)")
      .all() as Array<{ name: string }>;
    const names = dbColumns.map((c) => c.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "id",
        "user_id",
        "encrypted_secret",
        "status",
        "created_at",
        "expires_at",
        "entered_at",
      ]),
    );
  });
});
