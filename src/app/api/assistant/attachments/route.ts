/**
 * POST /api/assistant/attachments
 *
 * Start a chunked attachment upload. Each chunk then goes to
 * `PUT /api/assistant/attachments/:id` with `{ index, data }`; the chat turn
 * references the finished upload by id instead of carrying the file inline.
 *
 * Body: { name, contentType, size, totalChunks }
 * → { ok: true, data: { uploadId, chunkBytes } }
 */
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  ATTACHMENT_CHUNK_BYTES,
  MAX_ATTACHMENT_BYTES,
  attachmentKindOf,
} from "@/lib/assistant/attachments";
import { createAssistantUpload } from "@/lib/db/assistant-uploads";

export const dynamic = "force-dynamic";

function bad(code: string, message: string, status = 400): Response {
  return NextResponse.json({ ok: false, error: { code, message } }, { status });
}

export async function POST(req: Request): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) return bad("unauthenticated", "Login required", 401);

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return bad("bad_request", "Invalid JSON body");
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return bad("bad_request", "Invalid JSON body");
  }

  const contentType =
    typeof body.contentType === "string" ? body.contentType.toLowerCase().trim() : "";
  if (!attachmentKindOf(contentType)) {
    return bad("unsupported_attachment", `Unsupported attachment type: ${contentType || "unknown"}`);
  }
  const name =
    typeof body.name === "string" && body.name.trim()
      ? body.name.trim().slice(0, 200)
      : "upload";
  const size = typeof body.size === "number" && Number.isInteger(body.size) ? body.size : NaN;
  if (!Number.isFinite(size) || size <= 0) {
    return bad("bad_request", "Attachment size must be a positive integer");
  }
  if (size > MAX_ATTACHMENT_BYTES) {
    return bad("attachment_too_large", `Attachment exceeds ${MAX_ATTACHMENT_BYTES / 1024 / 1024}MB`);
  }
  const expectedChunks = Math.ceil(size / ATTACHMENT_CHUNK_BYTES);
  const totalChunks =
    typeof body.totalChunks === "number" && Number.isInteger(body.totalChunks)
      ? body.totalChunks
      : expectedChunks;
  if (totalChunks !== expectedChunks) {
    return bad("bad_request", "totalChunks does not match the attachment size");
  }

  const upload = await createAssistantUpload({
    userId: me.id,
    name,
    contentType,
    size,
    totalChunks,
  });
  return NextResponse.json({
    ok: true,
    data: { uploadId: upload.id, chunkBytes: ATTACHMENT_CHUNK_BYTES },
  });
}
