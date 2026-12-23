/**
 * Prepare a user-uploaded image for the model request.
 *
 * Large camera/design exports (a 4096×4096 PNG is easily 20 MB) exceed the
 * inline image budget and get replaced by a "too large" note, so the model
 * never sees them. Downscaling to a vision-friendly JPEG keeps the picture
 * visible without changing the stored original artifact.
 */
import sharp from "sharp";

/** Images at or below this size are sent as-is. */
export const INLINE_IMAGE_PASSTHROUGH_BYTES = 2 * 1024 * 1024;
export const INLINE_IMAGE_MAX_DIMENSION = 2048;
export const INLINE_IMAGE_JPEG_QUALITY = 85;

export interface InlineImage {
  bytes: Uint8Array;
  contentType: string;
}

export async function prepareImageForModel(
  bytes: Uint8Array,
  contentType: string,
): Promise<InlineImage> {
  if (bytes.byteLength <= INLINE_IMAGE_PASSTHROUGH_BYTES) {
    return { bytes, contentType };
  }
  try {
    const resized = await sharp(Buffer.from(bytes))
      .rotate()
      .resize({
        width: INLINE_IMAGE_MAX_DIMENSION,
        height: INLINE_IMAGE_MAX_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: INLINE_IMAGE_JPEG_QUALITY, mozjpeg: true })
      .toBuffer();
    if (resized.byteLength > 0 && resized.byteLength < bytes.byteLength) {
      return { bytes: new Uint8Array(resized), contentType: "image/jpeg" };
    }
  } catch {
    // A malformed or unsupported image still goes through unchanged so the
    // model can answer with whatever the bytes are, rather than failing the turn.
  }
  return { bytes, contentType };
}
