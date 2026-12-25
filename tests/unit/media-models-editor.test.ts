/**
 * tests/unit/media-models-editor.test.ts
 *
 * The structured media model table and its pure helpers. Models are edited as
 * rows (client name, upstream name, credits per call, enabled); these helpers
 * convert to and from the stored object and validate a table before save.
 */
import { describe, it, expect } from "vitest";
import {
  modelRowsProblem,
  modelsFromRows,
  rowsFromModels,
  type MediaModelRow,
} from "@/app/(admin)/admin/media-providers/MediaModelsEditor";
import { mediaCapabilityForModel, type MediaSpec } from "@/lib/media/spec";
import { MINIMAX_IMAGE_SPEC } from "@/lib/media/seeds";

function row(over: Partial<MediaModelRow> = {}): MediaModelRow {
  return {
    key: "k",
    clientId: "image-01",
    upstreamId: "image-01",
    pricePerItem: 0,
    enabled: true,
    ...over,
  };
}

describe("rowsFromModels", () => {
  it("reads every stored model into a row", () => {
    const rows = rowsFromModels({
      "image-01": { upstreamId: "image-01", pricePerItem: 5, enabled: true },
      "image-02": { upstreamId: "upstream-2", pricePerItem: 10, enabled: false },
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      clientId: "image-01",
      upstreamId: "image-01",
      pricePerItem: 5,
      enabled: true,
    });
    expect(rows[1]).toMatchObject({
      clientId: "image-02",
      upstreamId: "upstream-2",
      pricePerItem: 10,
      enabled: false,
    });
  });

  it("fills defaults for a partial stored entry", () => {
    const [first] = rowsFromModels({ "image-01": {} });
    expect(first.upstreamId).toBe("image-01");
    expect(first.pricePerItem).toBe(0);
    expect(first.enabled).toBe(true);
  });

  it("handles an absent models object", () => {
    expect(rowsFromModels(undefined)).toEqual([]);
  });
});

describe("modelsFromRows", () => {
  it("trims names and falls back to the client name for an empty upstream name", () => {
    expect(modelsFromRows([row({ clientId: " m ", upstreamId: "  " })])).toEqual({
      m: { upstreamId: "m", pricePerItem: 0, enabled: true },
    });
  });

  it("drops blank rows and clamps invalid prices", () => {
    expect(
      modelsFromRows([
        row({ clientId: "  " }),
        row({ clientId: "a", pricePerItem: -5 }),
        row({ clientId: "b", pricePerItem: Number.NaN }),
      ]),
    ).toEqual({
      a: { upstreamId: "image-01", pricePerItem: 0, enabled: true },
      b: { upstreamId: "image-01", pricePerItem: 0, enabled: true },
    });
  });

  it("round-trips through rowsFromModels", () => {
    const stored = {
      a: { upstreamId: "up-a", pricePerItem: 3, enabled: true },
      b: { upstreamId: "b", pricePerItem: 0, enabled: false },
    };
    expect(modelsFromRows(rowsFromModels(stored))).toEqual(stored);
  });
});

describe("modelRowsProblem", () => {
  it("accepts a valid table", () => {
    expect(modelRowsProblem([row(), row({ key: "k2", clientId: "image-02" })])).toBeNull();
  });

  it("rejects an empty client name", () => {
    expect(modelRowsProblem([row({ clientId: "  " })])).toBe("empty");
  });

  it("rejects duplicate client names after trimming", () => {
    expect(modelRowsProblem([row(), row({ key: "k2", clientId: " image-01 " })])).toBe(
      "duplicate:image-01",
    );
  });

  it("rejects a negative price", () => {
    expect(modelRowsProblem([row({ pricePerItem: -1 })])).toBe("negative");
  });
});

describe("mediaCapabilityForModel", () => {
  const specs = [
    { ...MINIMAX_IMAGE_SPEC, models: ["image-01"] },
    { ...MINIMAX_IMAGE_SPEC, capability: "video.generate", models: ["video-01"] },
  ] as unknown as MediaSpec[];

  it("matches a spec scoped to the client model", () => {
    expect(mediaCapabilityForModel(specs, "image-01")).toBe("image.generate");
    expect(mediaCapabilityForModel(specs, "video-01")).toBe("video.generate");
  });

  it("falls back to an unscoped spec, then the first spec", () => {
    const unscoped = [
      { ...MINIMAX_IMAGE_SPEC, capability: "video.generate", models: ["video-01"] },
      { ...MINIMAX_IMAGE_SPEC, capability: "image.generate" },
    ] as unknown as MediaSpec[];
    expect(mediaCapabilityForModel(unscoped, "unknown-model")).toBe("image.generate");
    expect(mediaCapabilityForModel(specs, "unknown-model")).toBe("image.generate");
    expect(mediaCapabilityForModel([], "unknown-model")).toBeNull();
  });
});
