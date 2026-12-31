/**
 * PUT    /api/assistant/attachments/:id → upload one chunk
 * DELETE /api/assistant/attachments/:id → discard a staged upload
 *
 * Body for PUT: { index: number, data: base64 string }
 */
import { defineRoute, fail, ok } from "@/lib/http/api";
import { ATTACHMENT_CHUNK_BYTES } from "@/lib/assistant/attachments";
import {
  addAssistantUploadChunk,
  deleteAssistantUpload,
  getAssistantUpload,
} from "@/lib/db/assistant-uploads";

export const dynamic = "force-dynamic";

export const PUT = defineRoute({
  auth: "user",
  handler: async ({ req, params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);

    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await req.json();
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return fail("bad_request", "Invalid JSON body", 400);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return fail("bad_request", "Invalid JSON body", 400);
    }

    const upload = await getAssistantUpload(params.id, me.id);
    if (!upload) return fail("not_found", "Upload not found", 404);

    const index =
      typeof body.index === "number" && Number.isInteger(body.index) ? body.index : -1;
    if (index < 0 || index >= upload.totalChunks) {
      return fail("bad_request", "Chunk index out of range", 400);
    }
    if (typeof body.data !== "string" || !body.data) {
      return fail("bad_request", "Chunk data is required", 400);
    }
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(Buffer.from(body.data, "base64"));
    } catch {
      return fail("bad_request", "Chunk data is not valid base64", 400);
    }
    if (bytes.byteLength === 0 || bytes.byteLength > ATTACHMENT_CHUNK_BYTES) {
      return fail("bad_request", "Chunk size is out of range", 400);
    }

    const updated = await addAssistantUploadChunk({
      uploadId: params.id,
      userId: me.id,
      index,
      data: bytes,
    });
    if (!updated) return fail("not_found", "Upload not found", 404);
    return ok({ received: index });
  },
});

export const DELETE = defineRoute({
  auth: "user",
  handler: async ({ params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    await deleteAssistantUpload(params.id, me.id);
    // Keep the legacy body `{ ok: true }` with no data property.
    return ok(undefined);
  },
});