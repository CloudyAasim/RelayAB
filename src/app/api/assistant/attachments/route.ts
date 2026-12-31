/**
 * POST /api/assistant/attachments
 *
 * Start a chunked attachment upload. Each chunk then goes to
 * `PUT /api/assistant/attachments/:id` with `{ index, data }`; the chat turn
 * references the finished upload by id instead of carrying the file inline.
 */
import { defineRoute, fail, ok } from "@/lib/http/api";
import {
  ATTACHMENT_CHUNK_BYTES,
  MAX_ATTACHMENT_BYTES,
  attachmentKindOf,
} from "@/lib/assistant/attachments";
import { createAssistantUpload } from "@/lib/db/assistant-uploads";

export const dynamic = "force-dynamic";

export const POST = defineRoute({
  auth: "user",
  handler: async ({ req, user: me }) => {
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

    const contentType =
      typeof body.contentType === "string" ? body.contentType.toLowerCase().trim() : "";
    if (!attachmentKindOf(contentType)) {
      return fail(
        "unsupported_attachment",
        `Unsupported attachment type: ${contentType || "unknown"}`,
        400,
      );
    }
    const name =
      typeof body.name === "string" && body.name.trim()
        ? body.name.trim().slice(0, 200)
        : "upload";
    const size =
      typeof body.size === "number" && Number.isInteger(body.size) ? body.size : NaN;
    if (!Number.isFinite(size) || size <= 0) {
      return fail("bad_request", "Attachment size must be a positive integer", 400);
    }
    if (size > MAX_ATTACHMENT_BYTES) {
      return fail(
        "attachment_too_large",
        `Attachment exceeds ${MAX_ATTACHMENT_BYTES / 1024 / 1024}MB`,
        400,
      );
    }
    const expectedChunks = Math.ceil(size / ATTACHMENT_CHUNK_BYTES);
    const totalChunks =
      typeof body.totalChunks === "number" && Number.isInteger(body.totalChunks)
        ? body.totalChunks
        : expectedChunks;
    if (totalChunks !== expectedChunks) {
      return fail("bad_request", "totalChunks does not match the attachment size", 400);
    }

    const upload = await createAssistantUpload({
      userId: me.id,
      name,
      contentType,
      size,
      totalChunks,
    });
    return ok({ uploadId: upload.id, chunkBytes: ATTACHMENT_CHUNK_BYTES });
  },
});