/**
 * src/lib/auth/apikey.ts
 *
 * Customer API key authentication.
 *
 * Flow:
 *   1. Parse `Authorization: Bearer <key>` from the request.
 *   2. Hash the key (sha256) → look up the key id in Redis.
 *   3. Fetch the full key record (quota, allowed models, expiry, ...).
 *   4. Run validation:
 *        a) Key.enabled?
 *        c) quotaUsed < quotaLimit?
 *        d) allowedModels includes the requested model?
 *
 *   On success: returns `{ ok: true, key, user }`.
 *   On failure: returns `{ ok: false, reason }` with a machine-readable
 *                code that maps to a specific HTTP error.
 */
import { sha256Hex } from "../crypto/hashing";
import { getApiKeyByPlaintext } from "../db/keys";
import { getUserById } from "../db/users";
import { ensureBootstrapped } from "../db/bootstrap";
import { modelAllowedFor } from "./model-access";
import {
  ApiKeySchema,
  UserSchema,
  type ApiKey,
  type User,
  type KeyValidationResult,
} from "../db/types";

// ---------------------------------------------------------------------------
// Bearer parsing
// ---------------------------------------------------------------------------

/**
 * Extract the Bearer token from an `Authorization` header value.
 * Returns null if the header is missing, malformed, or empty.
 *
 *   parseBearer("Bearer sk-relay-xxx")  → "sk-relay-xxx"
 *   parseBearer("bearer sk-relay-xxx")  → "sk-relay-xxx"   (case-insensitive)
 *   parseBearer("Basic dXNlcjpwYXNz")   → null
 *   parseBearer(undefined)              → null
 *   parseBearer("")                     → null
 */
export function parseBearer(authHeader: string | null | undefined): string | null {
  if (!authHeader || typeof authHeader !== "string") return null;
  const trimmed = authHeader.trim();
  if (trimmed.length < 7) return null; // "Bearer " + at least 1 char

  const spaceIdx = trimmed.indexOf(" ");
  if (spaceIdx === -1) return null;

  const scheme = trimmed.slice(0, spaceIdx).toLowerCase();
  if (scheme !== "bearer") return null;

  const token = trimmed.slice(spaceIdx + 1).trim();
  if (token.length === 0) return null;

  return token;
}

/**
 * Resolve the customer API key from whichever of the supported carriers is
 * present, in priority order:
 *
 *   1. `Authorization: Bearer <key>`   — OpenAI spec; what RelayAB mints keys for
 *   2. `x-api-key: <key>`             — Anthropic convention; many gateways
 *      (including OnlyOffice's Anthropic template) send the key this way
 *   3. `?api_key=<key>` query param   — legacy OpenAI-style clients and some
 *      "OpenAI-compatible" integrations (e.g. OnlyOffice's OpenAI template)
 *   4. `x-goog-api-key: <key>`        — the Google SDKs' convention, which is
 *      what a Gemini client sends
 *   5. `?key=<key>` query param       — the Gemini REST examples' convention
 *
 * Returns an `Authorization`-shaped string (`Bearer <key>`) so the result can
 * be fed straight into `authenticateBearer`, or `null` when no carrier is
 * present. Carriers are checked top-down; the first non-empty one wins.
 */
export function resolveAuthHeader(req: Request): string | null {
  const auth = req.headers.get("Authorization");
  if (auth && auth.trim().length > 0) {
    // Fast path: a well-formed Bearer header is what our own keys use.
    if (parseBearer(auth)) return auth;
  }

  const xApiKey = req.headers.get("x-api-key");
  if (xApiKey && xApiKey.trim().length > 0) {
    return `Bearer ${xApiKey.trim()}`;
  }

  const url = new URL(req.url);
  const queryKey = url.searchParams.get("api_key");
  if (queryKey && queryKey.length > 0) {
    return `Bearer ${queryKey}`;
  }

  // The Google carriers. Checked after the OpenAI ones so that a client which
  // sends both does not silently pick the wrong one.
  const xGoogKey = req.headers.get("x-goog-api-key");
  if (xGoogKey && xGoogKey.trim().length > 0) {
    return `Bearer ${xGoogKey.trim()}`;
  }
  const googleKey = url.searchParams.get("key");
  if (googleKey && googleKey.length > 0) {
    return `Bearer ${googleKey}`;
  }

  // No recognised carrier. Fall back to the raw Authorization header (if any)
  // so a malformed-but-present Bearer still reaches `authenticateBearer` and
  // yields a precise `missing_key`/`key_not_found` rather than a generic one.
  return auth;
}

// ---------------------------------------------------------------------------
// Key lookup
// ---------------------------------------------------------------------------

/**
 * Look up a customer API key by the plaintext.
 *
 * Returns null if:
 *   - The token is malformed (missing prefix, wrong length).
 *   - The sha256 hash isn't in Redis (unknown key).
 *   - The stored record fails schema validation (corruption).
 */
export async function lookupApiKey(
  plaintext: string,
): Promise<ApiKey | null> {
  if (!plaintext || !plaintext.startsWith("sk-relay-")) return null;

  // Goes through the repository rather than hitting the store directly: the
  // SQLite version has a UNIQUE index on `key_hash`, so this is one indexed
  // lookup instead of "resolve hash → id, then fetch the record".
  return getApiKeyByPlaintext(plaintext);
}

/**
 * Look up a user by id. Returns null if not found or malformed.
 */
export async function lookupUserById(userId: string): Promise<User | null> {
  if (!userId) return null;
  return getUserById(userId);
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * Validate that the API key is currently usable.
 *
 * Order of checks (early returns, cheap to expensive):
 *   1. key.enabled
 *   2. key.expiresAt
 *   3. owner account still enabled
 *   4. the OWNER's quota pool still has headroom
 *   5. model permission — intersection of owner whitelist and key whitelist
 *
 * Step 4 is the architecturally important one: quota is checked against the
 * user, not the key, so minting extra keys does not mint extra budget.
 */
export function checkKeyStatus(args: {
  key: ApiKey;
  user?: User;
  requestedModel?: string;
  now?: number;
  /**
   * For a call that cannot spend anything — reading the balance, listing the
   * models. An empty pool is a reason to refuse a *purchase*, not a reason to
   * refuse the question "how much is left"; a client asking that is exactly the
   * client that most needs an answer, and gating it here made the balance
   * endpoint unreachable in the one state it exists to report. The other checks
   * still apply: a disabled or expired key cannot read anything either.
   */
  skipQuotaCheck?: boolean;
  /**
   * Whether a **plan key** may pass.
   *
   * A plan key is not a relay key: its traffic is forwarded to a subscription
   * this deployment does not pay for, so it must never be allowed to spend the
   * relay pool. Default is therefore deny — the five handlers that can answer a
   * plan opt in and forward before this check is ever reached, and every other
   * surface refuses the key instead of quietly treating it as an ordinary one
   * with an unlimited model list.
   */
  allowPlanKey?: boolean;
}): KeyValidationResult {
  const { key, user, requestedModel, now = Date.now(), allowPlanKey = false } = args;

  // Admin override first: a force-disabled key must never serve traffic, even
  // if the `enabled` flag is still true (the admin API can set the flag on its
  // own, and only relying on `enabled` made that a silent no-op).
  if (key.forceDisabled) {
    return { ok: false, reason: "key_force_disabled", key, user };
  }

  if (!key.enabled) {
    return { ok: false, reason: "key_disabled", key };
  }

  if (key.expiresAt && Date.parse(key.expiresAt) <= now) {
    return { ok: false, reason: "key_expired", key };
  }

  if (key.planId && !allowPlanKey) {
    return { ok: false, reason: "plan_key_wrong_surface", key, user };
  }

  if (user && !args.skipQuotaCheck && !key.planId) {
    // A plan key is deliberately exempt: its traffic is paid for by the
    // subscription it names, so an exhausted relay balance must not lock the
    // account out of an upstream it already pays for. A relay key keeps the
    // check — that is the one that spends this deployment's money.
    if (user.quotaUsed >= user.quotaLimit) {
      return {
        ok: false,
        reason:
          user.quotaType === "tokens"
            ? "quota_exceeded_tokens"
            : "quota_exceeded_credits",
        key,
        user,
      };
    }
  }

  if (requestedModel && !(key.planId && allowPlanKey)) {
    // A plan key is deliberately exempt: a local plan's model name is one the
    // operator chose and no provider defines, and the plan's own pool is what
    // says which models it may reach. Running the relay's whitelist over the
    // plan's model would refuse every call the plan exists to serve.
    //
    // For a relay key the owner's whitelist is the outer bound; a key may
    // narrow it further but can never widen it. An empty list at either level
    // means "no additional restriction here".
    //
    // The rule lives in one place so that the catalogue, which advertises
    // what this key may call, cannot drift away from what is enforced here.
    if (!modelAllowedFor(requestedModel, key, user)) {
      return { ok: false, reason: "model_not_allowed", key, user };
    }
  }

  return { ok: true, reason: "ok", key, user };
}

/**
 * High-level: look up the key by Bearer token AND validate it.
 * Returns the user too so callers can attribute the request.
 */
export async function authenticateBearer(args: {
  authHeader: string | null | undefined;
  requestedModel?: string;
  /** See {@link checkKeyStatus}. For reads that cannot spend. */
  skipQuotaCheck?: boolean;
  /**
   * See {@link checkKeyStatus}. Set by the handlers that know how to answer a
   * plan key; everything else leaves it off and refuses the key.
   */
  allowPlanKey?: boolean;
}): Promise<KeyValidationResult> {
  const token = parseBearer(args.authHeader);
  if (!token) {
    return { ok: false, reason: "missing_key" };
  }

  // Fresh-instance self-heal (memoized): the very first proxied call after a
  // cold start may be the first request the instance ever sees.
  await ensureBootstrapped();

  const key = await lookupApiKey(token);
  if (!key) {
    return { ok: false, reason: "key_not_found" };
  }

  const user = await lookupUserById(key.userId);

  // The owner has to be resolved before validation because the quota pool and
  // the model whitelist both live on the user record.
  const result = checkKeyStatus({
    key,
    user: user ?? undefined,
    requestedModel: args.requestedModel,
    ...(args.skipQuotaCheck ? { skipQuotaCheck: true } : {}),
    ...(args.allowPlanKey ? { allowPlanKey: true } : {}),
  });
  return { ...result, user: user ?? undefined };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Parse an API key record from a Redis hash.
 * Internal to this module; the M4 repository will own this.
 */
function parseApiKeyFromHash(raw: Record<string, string>): ApiKey | null {
  try {
    const strVal = (v: unknown): string => String(v ?? "");
    return ApiKeySchema.parse({
      id: raw.id,
      userId: raw.userId,
      label: raw.label,
      expiresAt: raw.expiresAt && raw.expiresAt !== "" ? raw.expiresAt : null,
      forceDisabled: strVal(raw.forceDisabled) === "1",
      enabled: strVal(raw.enabled) === "1",
      allowedModels: raw.allowedModels ? raw.allowedModels.split(",").filter(Boolean) : [],
      createdAt: raw.createdAt,
      lastUsedAt: raw.lastUsedAt && raw.lastUsedAt !== "" ? raw.lastUsedAt : null,
    });
  } catch {
    return null;
  }
}

function parseUserFromHash(raw: Record<string, string>): User | null {
  try {
    // Back-compat: pre-pool records kept the allocation under
    // `quotaTypePerKey` / `quotaLimitPerKey`.
    const quotaType =
      (raw.quotaType as "credits" | "tokens" | undefined) ??
      (raw.quotaTypePerKey as "credits" | "tokens" | undefined) ??
      "credits";
    const quotaLimit =
      raw.quotaLimit && raw.quotaLimit !== ""
        ? Number(raw.quotaLimit)
        : raw.quotaLimitPerKey && raw.quotaLimitPerKey !== ""
          ? Number(raw.quotaLimitPerKey)
          : 0;
    const quotaUsed =
      raw.quotaUsed && raw.quotaUsed !== "" ? Number(raw.quotaUsed) : 0;
    const maxActiveKeys =
      raw.maxActiveKeys && raw.maxActiveKeys !== ""
        ? Number(raw.maxActiveKeys)
        : 0;
    const allowedModels = raw.allowedModels
      ? raw.allowedModels.split(",").filter(Boolean)
      : [];
    return UserSchema.parse({
      id: raw.id,
      username: raw.username,
      passwordHash: raw.passwordHash,
      role: raw.role,
      displayName: raw.displayName,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
      lastLoginAt: raw.lastLoginAt && raw.lastLoginAt !== "" ? raw.lastLoginAt : null,
      quotaType,
      quotaLimit,
      quotaUsed,
      maxActiveKeys,
      allowedModels,
    });
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Error → HTTP mapping
// ---------------------------------------------------------------------------

/**
 * Map a validation failure reason to (HTTP status, error code, message).
 */
export function reasonToHttp(reason: string): { status: number; code: string; message: string } {
  switch (reason) {
    case "missing_key":
      return { status: 401, code: "unauthorized", message: "Missing Authorization: Bearer <key>" };
    case "key_not_found":
      return { status: 401, code: "unauthorized", message: "Invalid API key" };
    case "key_disabled":
      return { status: 403, code: "key_disabled", message: "This API key has been disabled" };
    case "key_force_disabled":
      return {
        status: 403,
        code: "key_force_disabled",
        message: "This API key has been disabled by an administrator",
      };
    case "key_expired":
      return { status: 403, code: "key_expired", message: "This API key has expired" };
    case "plan_key_wrong_surface":
      return {
        status: 403,
        code: "plan_key_wrong_surface",
        message:
          "This key is bound to a plan and only works on the plan surfaces",
      };
    case "quota_exceeded_credits":
      return {
        // 429, not 403. The pool is empty rather than the request being forbidden,
        // and 429 is what an OpenAI client recognises as a limit it can back off
        // from — see `openAiErrorType`, which maps this to `insufficient_quota` so
        // a client that *does* back off still knows not to retry.
        status: 429,
        code: "quota_exceeded_credits",
        message: "积分 balance exhausted for this account",
      };
    case "quota_exceeded_tokens":
      return {
        status: 429,
        code: "quota_exceeded_tokens",
        message: "Token quota exhausted for this account",
      };
    case "model_not_allowed":
      return { status: 403, code: "model_not_allowed", message: "This key is not permitted to call this model" };
    default:
      return { status: 500, code: "internal_error", message: "Unknown validation failure" };
  }
}
