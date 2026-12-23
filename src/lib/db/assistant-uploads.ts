/**
 * Chunked upload staging for assistant attachments.
 *
 * Attachments used to travel inside the chat turn as base64 JSON, which hits
 * the reverse proxy's request-body cap once a picture is more than a few
 * megabytes. Uploading in bounded chunks keeps every request small; the chat
 * turn then references the completed upload by id and the bytes are moved into
 * `assistant_artifacts` under the real thread once the turn starts.
 *
 * Rows are owner-scoped on every read and write, and unfinished uploads are
 * swept after an hour so abandoned chunks do not accumulate forever.
 */
import { generateId } from "../crypto/hashing";
import { getAll, getOne, run } from "./sqlite";

export interface AssistantUpload {
  id: string;
  userId: string;
  name: string;
  contentType: string;
  size: number;
  totalChunks: number;
  createdAt: string;
}

interface UploadRow {
  id: string;
  user_id: string;
  name: string;
  content_type: string;
  size: number;
  total_chunks: number;
  created_at: string;
}

function rowToUpload(row: UploadRow): AssistantUpload {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    contentType: row.content_type,
    size: row.size,
    totalChunks: row.total_chunks,
    createdAt: row.created_at,
  };
}

export async function createAssistantUpload(input: {
  userId: string;
  name: string;
  contentType: string;
  size: number;
  totalChunks: number;
}): Promise<AssistantUpload> {
  // Sweep stale staging rows opportunistically; there is no scheduler for a
  // per-user temporary upload, and an hour is well past any real send.
  const cutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  run("DELETE FROM assistant_uploads WHERE created_at < ?", [cutoff]);

  const row: AssistantUpload = {
    id: generateId(),
    userId: input.userId,
    name: input.name,
    contentType: input.contentType,
    size: input.size,
    totalChunks: input.totalChunks,
    createdAt: new Date().toISOString(),
  };
  run(
    `INSERT INTO assistant_uploads
       (id, user_id, name, content_type, size, total_chunks, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [row.id, row.userId, row.name, row.contentType, row.size, row.totalChunks, row.createdAt],
  );
  return row;
}

export async function getAssistantUpload(
  id: string,
  userId: string,
): Promise<AssistantUpload | null> {
  if (!id || !userId) return null;
  const row = getOne<UploadRow>(
    "SELECT * FROM assistant_uploads WHERE id = ? AND user_id = ?",
    [id, userId],
  );
  return row ? rowToUpload(row) : null;
}

/** Store one chunk, replacing a retried index idempotently. */
export async function addAssistantUploadChunk(input: {
  uploadId: string;
  userId: string;
  index: number;
  data: Uint8Array;
}): Promise<AssistantUpload | null> {
  const upload = await getAssistantUpload(input.uploadId, input.userId);
  if (!upload) return null;
  run(
    `INSERT INTO assistant_upload_chunks (upload_id, idx, data)
     VALUES (?, ?, ?)
     ON CONFLICT(upload_id, idx) DO UPDATE SET data = excluded.data`,
    [input.uploadId, input.index, input.data],
  );
  return upload;
}

export type ReadUploadResult =
  | { ok: true; upload: AssistantUpload; bytes: Uint8Array }
  | { ok: false; reason: "not_found" | "incomplete" };

/** Assemble a finished upload; any missing or short chunk is refused. */
export async function readAssistantUploadBytes(
  uploadId: string,
  userId: string,
): Promise<ReadUploadResult> {
  const upload = await getAssistantUpload(uploadId, userId);
  if (!upload) return { ok: false, reason: "not_found" };
  const rows = getAll<{ idx: number; data: Uint8Array }>(
    "SELECT idx, data FROM assistant_upload_chunks WHERE upload_id = ? ORDER BY idx ASC",
    [uploadId],
  );
  if (rows.length !== upload.totalChunks) return { ok: false, reason: "incomplete" };
  for (let i = 0; i < rows.length; i += 1) {
    if (rows[i].idx !== i) return { ok: false, reason: "incomplete" };
  }
  const buffers = rows.map((row) => Buffer.from(row.data));
  const total = buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0);
  if (total !== upload.size) return { ok: false, reason: "incomplete" };
  return { ok: true, upload, bytes: new Uint8Array(Buffer.concat(buffers)) };
}

export async function deleteAssistantUpload(uploadId: string, userId: string): Promise<void> {
  run("DELETE FROM assistant_uploads WHERE id = ? AND user_id = ?", [uploadId, userId]);
}
