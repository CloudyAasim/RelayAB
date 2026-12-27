/**
 * tests/unit/media-provider-modes.test.ts
 *
 * A media provider declares how it is spoken to, in one of three ways:
 * `preset` (a built-in vendor template supplies the specs), `custom` (the
 * operator writes the declarative specs) or `passthrough` (the vendor's own
 * paths under /v1/raw, forwarded verbatim).
 *
 * The rules worth pinning are the ones an operator would only discover in
 * production: an empty allowlist on a passthrough provider means "any path",
 * a prefix that is not a path never matches, a mode typo must not silently fall
 * back to `custom` (which would quietly disable the passthrough they just set
 * up), and retired values are refused instead of being folded.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { __resetDbForTest } from "@/lib/db/sqlite";
import {
  createMediaProvider,
  getMediaProviderById,
  updateMediaProvider,
  toPublicMediaProvider,
  MediaProviderValidationError,
} from "@/lib/db/media-providers";
import { MEDIA_TEMPLATES } from "@/lib/media/seeds";

function base(mode?: string, paths?: string[]) {
  return {
    name: "Vendor",
    baseUrl: "https://v.test",
    apiKey: "k",
    ...(mode ? { mode: mode as never } : {}),
    ...(paths ? { passthroughPaths: paths } : {}),
  };
}

describe("media provider modes", () => {
  beforeEach(() => {
    __resetDbForTest();
  });

  it("defaults to custom", async () => {
    const provider = await createMediaProvider(base());
    expect(provider.mode).toBe("custom");
    expect(provider.presetId).toBe("");
    expect(provider.passthroughPaths).toEqual([]);
  });

  it("stores a passthrough provider without paths — an unrestricted one", async () => {
    const provider = await createMediaProvider(base("passthrough"));
    expect(provider.mode).toBe("passthrough");
    expect(provider.passthroughPaths).toEqual([]);
    expect(toPublicMediaProvider(provider).mode).toBe("passthrough");
  });

  it("keeps and normalises a passthrough allowlist", async () => {
    const provider = await createMediaProvider(
      base("passthrough", ["/v1/videos", " /v1/videos ", "", "/v1/images/edits"]),
    );
    expect(provider.mode).toBe("passthrough");
    // Trimmed and de-duplicated; blanks dropped.
    expect(provider.passthroughPaths).toEqual(["/v1/videos", "/v1/images/edits"]);
  });

  it("drops the allowlist for a custom provider", async () => {
    const provider = await createMediaProvider(base("custom", ["/v1/videos"]));
    expect(provider.mode).toBe("custom");
    expect(provider.passthroughPaths).toEqual([]);
  });

  it("refuses the retired mode spellings instead of folding them", async () => {
    for (const legacy of ["spec", "advanced", "simple", "restricted"]) {
      await expect(createMediaProvider(base(legacy))).rejects.toBeInstanceOf(
        MediaProviderValidationError,
      );
    }
  });

  it("derives specs and presetId from a built-in template", async () => {
    const provider = await createMediaProvider({
      ...base("preset"),
      presetId: "openai-image",
    });
    expect(provider.mode).toBe("preset");
    expect(provider.presetId).toBe("openai-image");
    expect(provider.specs).toEqual(MEDIA_TEMPLATES["openai-image"].specs);
    expect(provider.passthroughPaths).toEqual([]);
  });

  it("refuses retired template ids instead of resolving them", async () => {
    for (const legacy of ["openai-images", "openai-images-edit", "minimax-speech", "minimax-video"]) {
      await expect(
        createMediaProvider({ ...base("preset"), presetId: legacy }),
      ).rejects.toBeInstanceOf(MediaProviderValidationError);
    }
  });

  it("refuses a preset without a known template", async () => {
    await expect(createMediaProvider(base("preset"))).rejects.toBeInstanceOf(
      MediaProviderValidationError,
    );
    await expect(
      createMediaProvider({ ...base("preset"), presetId: "does-not-exist" }),
    ).rejects.toBeInstanceOf(MediaProviderValidationError);
  });

  it("refuses a prefix that is not a plain path", async () => {
    await expect(
      createMediaProvider(base("passthrough", ["v1/videos"])),
    ).rejects.toBeInstanceOf(MediaProviderValidationError);
    await expect(
      createMediaProvider(base("passthrough", ["/v1/../../admin"])),
    ).rejects.toBeInstanceOf(MediaProviderValidationError);
    await expect(
      createMediaProvider(base("passthrough", ["/v1/videos?x=1"])),
    ).rejects.toBeInstanceOf(MediaProviderValidationError);
  });

  it("refuses an unknown mode instead of falling back", async () => {
    await expect(createMediaProvider(base("passthrouh"))).rejects.toBeInstanceOf(
      MediaProviderValidationError,
    );
  });

  it("survives a round trip through the row mapper", async () => {
    const created = await createMediaProvider(base("passthrough", ["/v1/videos"]));
    const read = await getMediaProviderById(created.id);
    expect(read?.mode).toBe("passthrough");
    expect(read?.passthroughPaths).toEqual(["/v1/videos"]);
  });

  it("persists a mode and allowlist change on update", async () => {
    // The UPDATE used to bind mode and passthrough_paths without listing them
    // in the SET clause, so an edit in the panel never reached the row.
    const created = await createMediaProvider(base("custom"));
    const updated = await updateMediaProvider(created.id, {
      mode: "passthrough",
      passthroughPaths: ["/v1/videos"],
    });
    expect(updated?.mode).toBe("passthrough");
    expect(updated?.passthroughPaths).toEqual(["/v1/videos"]);

    const read = await getMediaProviderById(created.id);
    expect(read?.mode).toBe("passthrough");
    expect(read?.passthroughPaths).toEqual(["/v1/videos"]);
  });

  it("can turn a passthrough provider back into a custom one", async () => {
    const created = await createMediaProvider(base("passthrough", ["/v1/videos"]));
    const updated = await updateMediaProvider(created.id, {
      mode: "custom",
      passthroughPaths: ["/v1/videos"],
    });
    expect(updated?.mode).toBe("custom");
    expect(updated?.passthroughPaths).toEqual([]);
  });

  it("switching to preset replaces the stored specs with the template's", async () => {
    const created = await createMediaProvider(base("custom"));
    const updated = await updateMediaProvider(created.id, {
      mode: "preset",
      presetId: "openai-image",
    });
    expect(updated?.mode).toBe("preset");
    expect(updated?.presetId).toBe("openai-image");
    expect(updated?.specs).toEqual(MEDIA_TEMPLATES["openai-image"].specs);
  });
});
