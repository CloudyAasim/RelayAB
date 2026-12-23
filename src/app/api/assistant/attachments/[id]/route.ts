/**
 * PUT    /api/assistant/attachments/:id → upload one chunk
 * DELETE /api/assistant/attachments/:id → discard a staged upload
 *
 * Body for PUT: { index: number, data: base64 string }
 */
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { ATTACHMENT_CHUNK_BYTES } from "@/lib/assistant/attachments";
import {
  addAssistantUploadChunk,
  deleteAssistantUpload,
  getAssistantUpload,
} from "@/lib/db/assistant-uploads";

export const dynamic = "force-dynamic";

function bad(code: string, message: string, status = 400): Response {
  return NextResponse.json({ ok: false, error: { code, message } }, { status });
}

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) return bad("unauthenticated", "Login required", 401);
  const { id } = await context.params;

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

  const upload = await getAssistantUpload(id, me.id);
  if (!upload) return bad("not_found", "Upload not found", 404);

  const index =
    typeof body.index === "number" && Number.isInteger(body.index) ? body.index : -1;
  if (index < 0 || index >= upload.totalChunks) {
    return bad("bad_request", "Chunk index out of range");
  }
  if (typeof body.data !== "string" || !body.data) {
    return bad("bad_request", "Chunk data is required");
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(Buffer.from(body.data, "base64"));
  } catch {
    return bad("bad_request", "Chunk data is not valid base64");
  }
  if (bytes.byteLength === 0 || bytes.byteLength > ATTACHMENT_CHUNK_BYTES) {
    return bad("bad_request", "Chunk size is out of range");
  }

  const updated = await addAssistantUploadChunk({
    uploadId: id,
    userId: me.id,
    index,
    data: bytes,
  });
  if (!updated) return bad("not_found", "Upload not found", 404);
  return NextResponse.json({ ok: true, data: { received: index } });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) return bad("unauthenticated", "Login required", 401);
  const { id } = await context.params;
  await deleteAssistantUpload(id, me.id);
  return NextResponse.json({ ok: true });
}
