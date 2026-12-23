/**
 * Large user images are downscaled before being inlined into the model request.
 *
 * The inline budget used to drop a 20 MB 4096×4096 image entirely: the model
 * only saw the "- name：太大了，这次没有发给你。" note and told the user it
 * had received nothing. Downscaling to a vision-friendly JPEG keeps the image
 * visible while the stored original artifact stays untouched.
 */
import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  INLINE_IMAGE_PASSTHROUGH_BYTES,
  prepareImageForModel,
} from "@/lib/assistant/image-inline";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

describe("prepareImageForModel", () => {
  it("leaves small images untouched", async () => {
    const out = await prepareImageForModel(new Uint8Array(TINY_PNG), "image/png");
    expect(out.contentType).toBe("image/png");
    expect(Buffer.from(out.bytes).equals(TINY_PNG)).toBe(true);
  });

  it("downscales a large image to a smaller JPEG within the inline budget", async () => {
    // Random pixels resist PNG compression, so the source really is over the
    // 2 MB passthrough threshold — the case that used to be dropped.
    const width = 1100;
    const height = 1100;
    const raw = randomBytes(width * height * 3);
    const png = await sharp(Buffer.from(raw), {
      raw: { width, height, channels: 3 },
    })
      .png()
      .toBuffer();
    expect(png.byteLength).toBeGreaterThan(INLINE_IMAGE_PASSTHROUGH_BYTES);

    const out = await prepareImageForModel(new Uint8Array(png), "image/png");
    expect(out.contentType).toBe("image/jpeg");
    expect(out.bytes.byteLength).toBeLessThan(png.byteLength);
    expect(out.bytes.byteLength).toBeLessThan(INLINE_IMAGE_PASSTHROUGH_BYTES);
    const meta = await sharp(Buffer.from(out.bytes)).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBeLessThanOrEqual(2048);
    expect(meta.height).toBeLessThanOrEqual(2048);
  }, 30_000);

  it("the turn inlines the prepared image instead of dropping it", () => {
    const chat = readFileSync(
      join(process.cwd(), "src", "lib", "assistant", "chat.ts"),
      "utf-8",
    );
    expect(chat).toContain("prepareImageForModel");
    expect(chat).toContain("prepared.contentType");
  });
});
