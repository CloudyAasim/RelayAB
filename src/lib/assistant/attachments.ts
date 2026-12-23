/**
 * Shared limits and content-type rules for assistant attachments.
 *
 * The chat route and the chunked upload route both validate against the same
 * table. Duplicating these constants is how an upload would be accepted and
 * then refused by the turn that consumes it, or vice versa.
 */
export type AttachmentKind = "image" | "audio" | "video";

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_ATTACHMENTS = 6;
/**
 * Raw bytes per upload request. Base64 inflates by 4/3, so 2 MB stays around
 * 2.7 MB on the wire — comfortably under the reverse proxy's 10 MB body cap.
 */
export const ATTACHMENT_CHUNK_BYTES = 2 * 1024 * 1024;

export const ATTACHMENT_KINDS: Record<string, AttachmentKind> = {
  "image/png": "image",
  "image/jpeg": "image",
  "image/jpg": "image",
  "image/webp": "image",
  "image/gif": "image",
  "audio/mpeg": "audio",
  "audio/mp3": "audio",
  "audio/mp4": "audio",
  "audio/wav": "audio",
  "audio/x-wav": "audio",
  "audio/webm": "audio",
  "audio/ogg": "audio",
  "video/mp4": "video",
  "video/webm": "video",
};

export function attachmentKindOf(contentType: string): AttachmentKind | undefined {
  return ATTACHMENT_KINDS[contentType.toLowerCase().trim()];
}
