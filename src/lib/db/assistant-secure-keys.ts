/**
 * src/lib/db/assistant-secure-keys.ts
 *
 * Temporary, encrypted API keys entered through the assistant's secure input.
 *
 * The plaintext is never stored in a conversation, a tool result, or a pending
 * action's diff: the assistant only ever sees an opaque `keyId`, the user types
 * the secret directly into a password field backed by this module, and the
 * value is encrypted at rest with the deployment master key. It is decrypted
 * only when an approved provider create/update consumes it, and deleted as soon
 * as that write succeeds (or when the one-hour lifetime expires).
 */
import { generateId } from "../crypto/hashing";
import { decryptSecret, encryptSecret } from "../crypto/secrets";
import { getOne, run } from "./sqlite";

/** How long a secure key slot stays valid after it was requested. */
export const SECURE_KEY_TTL_MS = 60 * 60 * 1000;
export const SECURE_KEY_MAX_SECRET_LENGTH = 4000;

export type SecureKeyStatus = "awaiting" | "stored";

export interface AssistantSecureKey {
  id: string;
  userId: string;
  label: string;
  providerName: string;
  purpose: string;
  status: SecureKeyStatus;
  createdAt: string;
  expiresAt: string;
  enteredAt: string | null;
  encryptedSecret: string | null;
}

/** Public metadata — safe to send to the browser, never includes the secret. */
export interface PublicAssistantSecureKey {
  id: string;
  label: string;
  providerName: string;
  purpose: string;
  status: SecureKeyStatus;
  createdAt: string;
  expiresAt: string;
  enteredAt: string | null;
  expired: boolean;
}

interface SecureKeyRow {
  id: string;
  user_id: string;
  label: string;
  provider_name: string;
  purpose: string;
  encrypted_secret: string | null;
  status: string;
  created_at: string;
  expires_at: string;
  entered_at: string | null;
}

function rowToKey(row: SecureKeyRow): AssistantSecureKey {
  return {
    id: row.id,
    userId: row.user_id,
    label: row.label,
    providerName: row.provider_name ?? "",
    purpose: row.purpose ?? "",
    status: row.status === "stored" ? "stored" : "awaiting",
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    enteredAt: row.entered_at ?? null,
    encryptedSecret: row.encrypted_secret ?? null,
  };
}

export function isSecureKeyExpired(key: Pick<AssistantSecureKey, "expiresAt">, now = new Date()): boolean {
  const expires = Date.parse(key.expiresAt);
  return !Number.isFinite(expires) || expires <= now.getTime();
}

export function toPublicSecureKey(
  key: AssistantSecureKey,
  now = new Date(),
): PublicAssistantSecureKey {
  return {
    id: key.id,
    label: key.label,
    providerName: key.providerName,
    purpose: key.purpose,
    status: key.status,
    createdAt: key.createdAt,
    expiresAt: key.expiresAt,
    enteredAt: key.enteredAt,
    expired: isSecureKeyExpired(key, now),
  };
}

export type SecureKeyFailureCode =
  | "not_found"
  | "expired"
  | "not_entered"
  | "empty_secret"
  | "too_long"
  | "invalid_label";

export type SecureKeyResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: SecureKeyFailureCode; message: string };

/** Remove every row whose one-hour lifetime has passed. Returns rows deleted. */
export async function cleanupExpiredSecureKeys(now = new Date()): Promise<number> {
  return run("DELETE FROM assistant_secure_keys WHERE expires_at <= ?", [now.toISOString()]);
}

/** Create an empty key slot; the user fills the secret through the secure API. */
export async function createSecureKeyRequest(input: {
  userId: string;
  label: string;
  providerName?: string;
  purpose?: string;
  now?: Date;
}): Promise<SecureKeyResult<AssistantSecureKey>> {
  const label = input.label.trim();
  if (!label || label.length > 120) {
    return { ok: false, code: "invalid_label", message: "label must be 1–120 characters" };
  }
  const now = input.now ?? new Date();
  // Opportunistic sweep: the daily UTC 00:00 sweep is the backstop, this keeps
  // expired rows from piling up between sweeps.
  await cleanupExpiredSecureKeys(now);
  const key: AssistantSecureKey = {
    id: generateId(),
    userId: input.userId,
    label,
    providerName: (input.providerName ?? "").trim().slice(0, 120),
    purpose: (input.purpose ?? "").trim().slice(0, 200),
    status: "awaiting",
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + SECURE_KEY_TTL_MS).toISOString(),
    enteredAt: null,
    encryptedSecret: null,
  };
  run(
    `INSERT INTO assistant_secure_keys
       (id, user_id, label, provider_name, purpose, encrypted_secret, status,
        created_at, expires_at, entered_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      key.id,
      key.userId,
      key.label,
      key.providerName,
      key.purpose,
      null,
      key.status,
      key.createdAt,
      key.expiresAt,
      null,
    ],
  );
  return { ok: true, value: key };
}

export async function getSecureKey(
  id: string,
  userId: string,
): Promise<AssistantSecureKey | null> {
  if (!id || !userId) return null;
  const row = getOne<SecureKeyRow>(
    "SELECT * FROM assistant_secure_keys WHERE id = ? AND user_id = ?",
    [id, userId],
  );
  return row ? rowToKey(row) : null;
}

/** Store or replace the secret for a slot owned by `userId`. */
export async function storeSecureKeySecret(input: {
  id: string;
  userId: string;
  secret: string;
  now?: Date;
}): Promise<SecureKeyResult<AssistantSecureKey>> {
  const now = input.now ?? new Date();
  const key = await getSecureKey(input.id, input.userId);
  if (!key) return { ok: false, code: "not_found", message: "安全密钥请求不存在或已失效" };
  if (isSecureKeyExpired(key, now)) {
    await destroySecureKey(input.id, input.userId);
    return { ok: false, code: "expired", message: "安全密钥已超过 1 小时有效期，请重新请求" };
  }
  if (typeof input.secret !== "string" || input.secret.trim().length === 0) {
    return { ok: false, code: "empty_secret", message: "密钥不能为空" };
  }
  if (input.secret.length > SECURE_KEY_MAX_SECRET_LENGTH) {
    return { ok: false, code: "too_long", message: "密钥长度超出限制" };
  }
  const encrypted = encryptSecret(input.secret);
  const enteredAt = now.toISOString();
  run(
    `UPDATE assistant_secure_keys
        SET encrypted_secret = ?, status = 'stored', entered_at = ?
      WHERE id = ? AND user_id = ?`,
    [encrypted, enteredAt, input.id, input.userId],
  );
  const updated = await getSecureKey(input.id, input.userId);
  if (!updated) return { ok: false, code: "not_found", message: "安全密钥请求不存在或已失效" };
  return { ok: true, value: updated };
}

/**
 * Decrypt a stored secret for immediate use by an approved write.
 *
 * The caller must destroy the row after the write succeeds; if the write fails
 * the key stays available until its one-hour expiry so the administrator can
 * retry without retyping.
 */
export async function readSecureKeySecret(input: {
  id: string;
  userId: string;
  now?: Date;
}): Promise<SecureKeyResult<{ secret: string; record: AssistantSecureKey }>> {
  const now = input.now ?? new Date();
  const key = await getSecureKey(input.id, input.userId);
  if (!key) return { ok: false, code: "not_found", message: "安全密钥不存在、已使用或已过期" };
  if (isSecureKeyExpired(key, now)) {
    await destroySecureKey(input.id, input.userId);
    return { ok: false, code: "expired", message: "安全密钥已超过 1 小时有效期，请重新请求" };
  }
  if (!key.encryptedSecret) {
    return { ok: false, code: "not_entered", message: "安全密钥尚未在输入框中提交" };
  }
  try {
    const secret = decryptSecret(key.encryptedSecret);
    return { ok: true, value: { secret, record: key } };
  } catch {
    await destroySecureKey(input.id, input.userId);
    return { ok: false, code: "not_found", message: "安全密钥无法解密，已销毁，请重新输入" };
  }
}

/** Overwrite then remove a slot — called after use, cancellation, or expiry. */
export async function destroySecureKey(id: string, userId: string): Promise<boolean> {
  // Overwrite first so the ciphertext does not linger in a free page before
  // the delete is committed.
  run(
    "UPDATE assistant_secure_keys SET encrypted_secret = NULL, status = 'awaiting' WHERE id = ? AND user_id = ?",
    [id, userId],
  );
  return run("DELETE FROM assistant_secure_keys WHERE id = ? AND user_id = ?", [id, userId]) > 0;
}

/**
 * Next UTC midnight strictly after `now`.
 *
 * Exported so the scheduler's timing can be tested without waiting a day.
 */
export function nextUtcMidnight(now = new Date()): Date {
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0),
  );
  return next;
}
