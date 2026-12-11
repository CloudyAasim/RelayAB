/**
 * tests/unit/auth-apikey.test.ts
 *
 * Validates customer API key authentication:
 * - parseBearer handles all common Authorization header shapes
 * - checkKeyStatus correctly handles every failure reason
 * - authenticateBearer end-to-end against the in-memory SQLite database
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  parseBearer,
  checkKeyStatus,
  authenticateBearer,
  reasonToHttp,
  resolveAuthHeader,
} from "@/lib/auth/apikey";
import { __resetDbForTest, run, toDbBool } from "@/lib/db/sqlite";
import { generateApiKey, sha256Hex } from "@/lib/crypto/hashing";
import type { ApiKey, User } from "@/lib/db/types";

const NOW = new Date("2026-09-21T10:00:00Z").getTime();

function makeKey(overrides: Partial<ApiKey> = {}): ApiKey {
  return {
    id: "01JK0001",
    userId: "01JU0001",
    label: "test",
    expiresAt: null,
    enabled: true,
    forceDisabled: false,
    allowedModels: [],
    planId: null,
    createdAt: "2026-09-01T00:00:00Z",
    lastUsedAt: null,
    ...overrides,
  };
}

/**
 * Owner of the key above. The quota pool and the model whitelist live here,
 * which is the whole point of the user-centric model under test.
 */
function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "01JU0001",
    username: "owner",
    passwordHash: "$2a$12$notarealhash",
    role: "user",
    displayName: "Owner",
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: "2026-09-01T00:00:00Z",
    lastLoginAt: null,
    quotaType: "credits",
    quotaLimit: 1000,
    quotaUsed: 0,
    maxActiveKeys: 0,
    allowedModels: [],
    allowedSearchProviders: [],
    allowedPlans: [],
    groupId: null,
    ...overrides,
  };
}

/**
 * Insert a key row for `plain`.
 *
 * The plaintext is a parameter because `key_hash` and `key_prefix` are write-only
 * columns: `ApiKey` does not carry them any more (it crosses the RSC boundary, so
 * anything on it is published in the page), which leaves the plaintext as the only
 * source an INSERT can derive them from.
 */
async function seedKey(key: ApiKey, plain: string, user: User = makeUser()): Promise<string> {
  await seedUser(user);
  run(
    `INSERT INTO api_keys
       (id, user_id, label, key_hash, key_prefix, expires_at,
        force_disabled, enabled, allowed_models, created_at, last_used_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [
      key.id,
      key.userId,
      key.label,
      sha256Hex(plain),
      plain.slice(0, 12) + "..." + plain.slice(-4),
      key.expiresAt ?? null,
      toDbBool(key.forceDisabled),
      toDbBool(key.enabled),
      JSON.stringify(key.allowedModels),
      key.createdAt,
      key.lastUsedAt ?? null,
    ],
  );
  return key.id;
}

async function seedUser(user: User): Promise<void> {
  run(
    `INSERT INTO users
       (id, username, password_hash, role, display_name, timezone,
        created_at, updated_at, last_login_at, quota_type, quota_limit,
        quota_used, max_active_keys, allowed_models)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      user.id,
      user.username,
      user.passwordHash,
      user.role,
      user.displayName,
      null,
      user.createdAt,
      user.updatedAt,
      user.lastLoginAt ?? null,
      user.quotaType,
      user.quotaLimit,
      user.quotaUsed,
      user.maxActiveKeys,
      JSON.stringify(user.allowedModels),
    ],
  );
}

describe("parseBearer", () => {
  it("accepts well-formed header", () => {
    expect(parseBearer("Bearer sk-relay-abc")).toBe("sk-relay-abc");
  });
  it("is case-insensitive on scheme", () => {
    expect(parseBearer("bearer sk-relay-abc")).toBe("sk-relay-abc");
    expect(parseBearer("BEARER sk-relay-abc")).toBe("sk-relay-abc");
  });
  it("trims whitespace", () => {
    expect(parseBearer("  Bearer   sk-relay-abc  ")).toBe("sk-relay-abc");
  });
  it("rejects Basic auth", () => {
    expect(parseBearer("Basic dXNlcjpwYXNz")).toBeNull();
  });
  it("rejects empty / missing", () => {
    expect(parseBearer("")).toBeNull();
    expect(parseBearer(undefined)).toBeNull();
    expect(parseBearer(null)).toBeNull();
  });
  it("rejects scheme-only", () => {
    expect(parseBearer("Bearer")).toBeNull();
    expect(parseBearer("Bearer ")).toBeNull();
  });
  it("rejects non-string", () => {
    // @ts-expect-error runtime check
    expect(parseBearer(123)).toBeNull();
  });
});

describe("resolveAuthHeader", () => {
  function request(url: string, headers: Record<string, string> = {}): Request {
    return new Request(`https://relay.test${url}`, { headers });
  }

  it("prefers a well-formed Authorization Bearer header", () => {
    const out = resolveAuthHeader(
      request("/v1/models", {
        Authorization: "Bearer sk-relay-abc",
        "x-api-key": "sk-relay-other",
      }),
    );
    expect(out).toBe("Bearer sk-relay-abc");
  });

  it("accepts x-api-key when Authorization is absent (Anthropic / OnlyOffice)", () => {
    const out = resolveAuthHeader(
      request("/v1/chat/completions", { "x-api-key": "sk-relay-abc" }),
    );
    expect(out).toBe("Bearer sk-relay-abc");
  });

  it("accepts the legacy ?api_key= query param (OpenAI-compatible clients)", () => {
    const out = resolveAuthHeader(request("/v1/models?api_key=sk-relay-abc"));
    expect(out).toBe("Bearer sk-relay-abc");
  });

  it("falls back to a raw Authorization header so errors stay precise", () => {
    // "Basic" is not a Bearer; parseBearer fails, but we still hand the
    // header to authenticateBearer so it can report the right reason.
    const out = resolveAuthHeader(
      request("/v1/models", { Authorization: "Basic dXNlcjpwYXNz" }),
    );
    expect(out).toBe("Basic dXNlcjpwYXNz");
  });

  it("returns null when no carrier is present", () => {
    const out = resolveAuthHeader(request("/v1/models"));
    expect(out).toBeNull();
  });

  it("ignores blank header values but still falls through to other carriers", () => {
    const out = resolveAuthHeader(
      request("/v1/models", { Authorization: "   ", "x-api-key": "sk-relay-abc" }),
    );
    expect(out).toBe("Bearer sk-relay-abc");
  });
});

describe("checkKeyStatus", () => {
  it("returns ok for a fresh key", () => {
    const r = checkKeyStatus({ key: makeKey(), now: NOW });
    expect(r.ok).toBe(true);
    expect(r.reason).toBe("ok");
  });

  it("returns key_disabled when disabled", () => {
    const r = checkKeyStatus({
      key: makeKey({ enabled: false }),
      now: NOW,
    });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("key_disabled");
  });

  it("returns key_force_disabled when an admin force-disabled the key", () => {
    // The admin override must win even if `enabled` is still true: the toggle
    // endpoint accepts `{ forceDisabled: true }` on its own, and relying on the
    // UI to also flip `enabled` made that combination a silent no-op.
    const key = makeKey({ enabled: true, forceDisabled: true });
    const result = checkKeyStatus({ key, user: makeUser() });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("key_force_disabled");
  });

  it("returns key_expired when expiresAt is in the past", () => {
    const r = checkKeyStatus({
      key: makeKey({ expiresAt: "2020-01-01T00:00:00Z" }),
      now: NOW,
    });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("key_expired");
  });

  it("refuses a plan key on a surface that does not forward plans", () => {
    // A plan key carries an empty `allowedModels`, which everywhere else means
    // "no model restriction". If it were treated as an ordinary key it would
    // reach every provider on this deployment's credit, which is the opposite
    // of what it is for.
    const r = checkKeyStatus({
      key: makeKey({ planId: "plan_1" }),
      user: makeUser({ quotaLimit: 1000 }),
      now: NOW,
    });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("plan_key_wrong_surface");
  });

  it("lets a plan key through where plans are forwarded, and never charges the pool", () => {
    const r = checkKeyStatus({
      key: makeKey({ planId: "plan_1" }),
      // A spent pool must not lock the account out of an upstream it pays for.
      user: makeUser({ quotaType: "credits", quotaLimit: 100, quotaUsed: 100 }),
      now: NOW,
      allowPlanKey: true,
    });
    expect(r.ok).toBe(true);
  });

  it("does not flag an unexpired key", () => {
    const r = checkKeyStatus({
      key: makeKey({ expiresAt: "2030-01-01T00:00:00Z" }),
      now: NOW,
    });
    expect(r.ok).toBe(true);
  });

  it("returns quota_exceeded_credits when the OWNER's pool is spent", () => {
    const r = checkKeyStatus({
      key: makeKey(),
      user: makeUser({ quotaType: "credits", quotaLimit: 100, quotaUsed: 100 }),
      now: NOW,
    });
    expect(r.reason).toBe("quota_exceeded_credits");
  });

  it("returns quota_exceeded_tokens when the OWNER's token pool is spent", () => {
    const r = checkKeyStatus({
      key: makeKey(),
      user: makeUser({ quotaType: "tokens", quotaLimit: 50_000, quotaUsed: 50_000 }),
      now: NOW,
    });
    expect(r.reason).toBe("quota_exceeded_tokens");
  });

  it("does not flag an owner who still has headroom", () => {
    const r = checkKeyStatus({
      key: makeKey(),
      user: makeUser({ quotaLimit: 100, quotaUsed: 99 }),
      now: NOW,
    });
    expect(r.ok).toBe(true);
  });

  it("treats an unallocated pool (limit 0) as exhausted", () => {
    const r = checkKeyStatus({
      key: makeKey(),
      user: makeUser({ quotaLimit: 0, quotaUsed: 0 }),
      now: NOW,
    });
    // "0 credits granted" blocks calls rather than meaning "unlimited".
    expect(r.reason).toBe("quota_exceeded_credits");
  });

  it("minting extra keys does not mint extra budget", () => {
    // Two different keys, same owner, same exhausted pool → both refused.
    const owner = makeUser({ quotaLimit: 100, quotaUsed: 100 });
    const a = checkKeyStatus({ key: makeKey(), user: owner, now: NOW });
    const b = checkKeyStatus({
      key: makeKey({ id: "01JK0002" }),
      user: owner,
      now: NOW,
    });
    expect(a.reason).toBe("quota_exceeded_credits");
    expect(b.reason).toBe("quota_exceeded_credits");
  });

  it("the owner whitelist is the outer bound on models", () => {
    const r = checkKeyStatus({
      key: makeKey(),
      user: makeUser({ allowedModels: ["gpt-4o-mini"] }),
      requestedModel: "claude-3-5-sonnet",
      now: NOW,
    });
    expect(r.reason).toBe("model_not_allowed");
  });

  it("a key can narrow but never widen the owner's whitelist", () => {
    const owner = makeUser({ allowedModels: ["gpt-4o-mini"] });
    // Key asks for something the owner cannot reach → still refused.
    const widened = checkKeyStatus({
      key: makeKey({ allowedModels: ["claude-3-5-sonnet"] }),
      user: owner,
      requestedModel: "claude-3-5-sonnet",
      now: NOW,
    });
    expect(widened.reason).toBe("model_not_allowed");

    // Key narrows to a model the owner holds → allowed.
    const narrowed = checkKeyStatus({
      key: makeKey({ allowedModels: ["gpt-4o-mini"] }),
      user: owner,
      requestedModel: "gpt-4o-mini",
      now: NOW,
    });
    expect(narrowed.ok).toBe(true);
  });

  it("returns model_not_allowed when requested model not in whitelist", () => {
    const r = checkKeyStatus({
      key: makeKey({ allowedModels: ["gpt-4o-mini"] }),
      requestedModel: "claude-3-5-sonnet",
      now: NOW,
    });
    expect(r.reason).toBe("model_not_allowed");
  });

  it("allows whitelisted model", () => {
    const r = checkKeyStatus({
      key: makeKey({ allowedModels: ["gpt-4o-mini"] }),
      requestedModel: "gpt-4o-mini",
      now: NOW,
    });
    expect(r.ok).toBe(true);
  });

  it("ignores allowedModels when list is empty (all models allowed)", () => {
    const r = checkKeyStatus({
      key: makeKey({ allowedModels: [] }),
      requestedModel: "any-model",
      now: NOW,
    });
    expect(r.ok).toBe(true);
  });

  it("does not check models when requestedModel is not provided", () => {
    const r = checkKeyStatus({
      key: makeKey({ allowedModels: ["only-this"] }),
      now: NOW,
    });
    expect(r.ok).toBe(true);
  });
});

describe("reasonToHttp", () => {
  it("maps each reason correctly", () => {
    expect(reasonToHttp("missing_key")).toEqual({
      status: 401, code: "unauthorized", message: expect.any(String),
    });
    expect(reasonToHttp("key_not_found").status).toBe(401);
    expect(reasonToHttp("key_disabled").status).toBe(403);
    expect(reasonToHttp("key_force_disabled").status).toBe(403);
    expect(reasonToHttp("key_force_disabled").code).toBe("key_force_disabled");
    expect(reasonToHttp("key_expired").status).toBe(403);
    // 429, not 403: a spent pool is a limit, not a permission. 403 reads as
    // "you are not allowed to", and a client given one never thinks to top up —
    // while a client that backs off and retries a 429 would retry a pool that is
    // not coming back for ever. The `type` it carries (`insufficient_quota`
    // rather than `rate_limit_error`) is what tells the two apart.
    expect(reasonToHttp("quota_exceeded_credits").status).toBe(429);
    expect(reasonToHttp("quota_exceeded_tokens").status).toBe(429);
    expect(reasonToHttp("model_not_allowed").status).toBe(403);
    expect(reasonToHttp("unknown").status).toBe(500);
  });
});

describe("authenticateBearer (end-to-end with the in-memory SQLite database)", () => {
  beforeEach(() => {
    __resetDbForTest();
  });

  it("returns missing_key when header is absent", async () => {
    const r = await authenticateBearer({ authHeader: null });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("missing_key");
  });

  it("returns key_not_found for unknown key", async () => {
    const r = await authenticateBearer({
      authHeader: "Bearer sk-relay-unknownkey",
    });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("key_not_found");
  });

  it("returns ok for a valid key", async () => {
    const plain = generateApiKey();
    const key = makeKey();
    await seedKey(key, plain);

    const r = await authenticateBearer({ authHeader: `Bearer ${plain}` });
    expect(r.ok).toBe(true);
    expect(r.reason).toBe("ok");
    expect(r.key?.id).toBe(key.id);
  });

  it("enforces model whitelist end-to-end", async () => {
    const plain = generateApiKey();
    const key = makeKey({ allowedModels: ["gpt-4o-mini"] });
    await seedKey(key, plain);

    const r = await authenticateBearer({
      authHeader: `Bearer ${plain}`,
      requestedModel: "claude-3-5-sonnet",
    });
    expect(r.reason).toBe("model_not_allowed");
  });

  it("enforces disabled key end-to-end", async () => {
    const plain = generateApiKey();
    const key = makeKey({ enabled: false });
    await seedKey(key, plain);

    const r = await authenticateBearer({ authHeader: `Bearer ${plain}` });
    expect(r.reason).toBe("key_disabled");
  });

  it("enforces the owner's exhausted quota end-to-end", async () => {
    const plain = generateApiKey();
    const key = makeKey();
    await seedKey(key, plain, makeUser({ quotaLimit: 100, quotaUsed: 100 }));

    const r = await authenticateBearer({ authHeader: `Bearer ${plain}` });
    expect(r.reason).toBe("quota_exceeded_credits");
  });

});

/**
 * `skipQuotaCheck` exists for one caller: `GET /v1/credits`, which cannot spend
 * anything and so must be answerable when the pool is empty. The risk is the
 * obvious one — a flag that lets an empty pool through is exactly what must never
 * happen on the spending paths, so both halves are pinned here: the flag opens the
 * read, and nothing else does.
 */
describe("skipQuotaCheck opens the read and nothing else", () => {
  // Its own reset: the end-to-end case seeds a user, and without this it would
  // collide with the identically-named one in the describe above.
  beforeEach(() => {
    __resetDbForTest();
  });

  const spent = () => makeUser({ quotaLimit: 100, quotaUsed: 100 });

  it("a caller that cannot spend may read an empty pool", () => {
    const r = checkKeyStatus({ key: makeKey(), user: spent(), skipQuotaCheck: true, now: NOW });
    expect(r.ok).toBe(true);
  });

  it("the same caller spending is still refused", () => {
    // No flag. This is the default, and the flag has to be passed deliberately.
    const r = checkKeyStatus({ key: makeKey(), user: spent(), now: NOW });
    expect(r.reason).toBe("quota_exceeded_credits");
  });

  it("it does not become a way around a disabled or expired key", () => {
    // Only the pool check is skipped. A credential the operator has withdrawn
    // reads nothing, whatever the caller says it is doing.
    expect(
      checkKeyStatus({ key: makeKey({ enabled: false }), user: spent(), skipQuotaCheck: true, now: NOW })
        .reason,
    ).toBe("key_disabled");
    expect(
      checkKeyStatus({
        key: makeKey({ expiresAt: "2020-01-01T00:00:00Z" }),
        user: spent(),
        skipQuotaCheck: true,
        now: NOW,
      }).reason,
    ).toBe("key_expired");
  });

  it("and it does not become a way around the model whitelist", () => {
    const r = checkKeyStatus({
      key: makeKey({ allowedModels: ["model-a"] }),
      user: spent(),
      requestedModel: "model-b",
      skipQuotaCheck: true,
      now: NOW,
    });
    expect(r.reason).toBe("model_not_allowed");
  });

  it("end to end, the read authenticates where spending would not", async () => {
    const plain = generateApiKey();
    const key = makeKey();
    await seedKey(key, plain, spent());

    const spending = await authenticateBearer({ authHeader: `Bearer ${plain}` });
    expect(spending.reason).toBe("quota_exceeded_credits");

    const reading = await authenticateBearer({
      authHeader: `Bearer ${plain}`,
      skipQuotaCheck: true,
    });
    expect(reading.ok).toBe(true);
    expect(reading.user?.quotaLimit).toBe(100);
  });
});
