/**
 * Model-row editing — the data layer behind the provider create form and the
 * edit modal.
 *
 * Regression context (reported from the admin UI):
 *   1. typing in the client model id lost focus after every keystroke, because
 *      the row's React key *was* the value being edited;
 *   2. the edit modal could not set the context window, output cap or credit
 *      cost at all — it only edited upstream→client mappings, and the PATCH
 *      route did not even accept `modelConfigs`.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { PatchSchema } from "@/app/api/admin/providers/[id]/route";
import {
  DEFAULT_CONTEXT_LENGTH,
  DEFAULT_MAX_OUTPUT_TOKENS,
  duplicateClientIds,
  mergeFetchedModels,
  newModelRow,
  rowsFromProvider,
  rowsToPayload,
} from "@/app/(admin)/admin/providers/model-rows";

const SRC = join(__dirname, "..", "..", "src");
const read = (relative: string): string => readFileSync(join(SRC, relative), "utf-8");

describe("rowsFromProvider", () => {
  it("loads the mapping together with its per-model config", () => {    const rows = rowsFromProvider(
      { "gpt-4o": "gpt-4o-2024-08-06" },
      {
        "gpt-4o": {
          upstreamId: "gpt-4o-2024-08-06",
          contextLength: 200000,
          maxOutputTokens: 16384,
          inputCost: 12,
          outputCost: 34,
        },
      },
    );
    expect(rows).toEqual([
      {
        id: "saved-0",
        clientId: "gpt-4o",
        upstreamId: "gpt-4o-2024-08-06",
        contextLength: 200000,
        maxOutputTokens: 16384,
        // What the vendor published; empty is a real answer, not a missing one.
        reasoningLevels: [],
        // Absent from the stored config above, so the row claims the model does
        // take an effort. A row predating the flag must not come back declaring
        // the opposite, which would grey a working control out on upgrade.
        reasoningEffortSupported: true,
        // A row written before the field existed reads back as a conversation
        // model: that is what those rows were, and reading a vector model back
        // as a chat one would file it in the wrong group of the account's
        // model list.
        purpose: "chat",
        inputCost: 12,
        outputCost: 34,
      },
    ]);
  });

  it("falls back to library defaults for a mapping with no config yet", () => {
    const [row] = rowsFromProvider({ "gpt-4o": "gpt-4o-2024-08-06" }, {});
    expect(row.contextLength).toBe(DEFAULT_CONTEXT_LENGTH);
    expect(row.maxOutputTokens).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    expect(row.inputCost).toBe(0);
  });

  describe("the declared effort support", () => {
    it("reads a row that predates the flag as undeclared, not unsupported", () => {
      // The upgrade case. A model whose vendor documents that it ignores
      // `reasoning_effort` is a claim somebody made; a model whose row simply has
      // no such field is a gap in our knowledge. Reading the second as the first
      // would grey out a working control on every model at once, the day the
      // column appeared.
      const [row] = rowsFromProvider({ m: "m" }, { m: { upstreamId: "m" } });
      expect(row.reasoningEffortSupported).toBe(true);
    });

    it("reads an explicit false as a fact about the vendor", () => {
      const [row] = rowsFromProvider(
        { m: "m" },
        { m: { upstreamId: "m", reasoningEffortSupported: false } },
      );
      expect(row.reasoningEffortSupported).toBe(false);
    });

    it("survives a save of an unrelated field", () => {
      // Saving the form rewrites the whole config. If the declaration were not
      // written back, editing a price would silently hand the operator a working
      // dropdown again for a model that does not have one.
      const [row] = rowsFromProvider(
        { m: "m" },
        { m: { upstreamId: "m", reasoningEffortSupported: false } },
      );
      const { modelConfigs } = rowsToPayload([{ ...row, inputCost: 5 }]);
      const saved = modelConfigs.m as Record<string, unknown>;
      expect(saved.reasoningEffortSupported).toBe(false);
      expect(saved.inputCost).toBe(5);
    });

    it("writes no flag at all for a model that takes an effort", () => {
      // Redundant `true` on every row of every deployment, for a field the read
      // schema already defaults. Absent is the same answer for a third of the
      // bytes.
      const [row] = rowsFromProvider({ m: "m" }, { m: { upstreamId: "m" } });
      const { modelConfigs } = rowsToPayload([row]);
      expect(modelConfigs.m).not.toHaveProperty("reasoningEffortSupported");
    });
  });

  it("gives rows ids that do not depend on the client model id", () => {
    // The id is what React keys on; deriving it from the editable client id is
    // the bug this replaced.
    const [row] = rowsFromProvider({ "gpt-4o": "up" }, {});
    expect(row.id).not.toContain("gpt-4o");
  });
});

describe("rowsToPayload", () => {
  it("keeps mapping and config in step", () => {
    const rows = [
      newModelRow({
        clientId: "gpt-4o",
        upstreamId: "gpt-4o-2024-08-06",
        contextLength: 200000,
        maxOutputTokens: 16384,
        inputCost: 12,
        outputCost: 34,
      }),
    ];
    const { modelMapping, modelConfigs } = rowsToPayload(rows);
    expect(modelMapping).toEqual({ "gpt-4o": "gpt-4o-2024-08-06" });
    expect(modelConfigs["gpt-4o"]).toEqual({
      clientId: "gpt-4o",
      upstreamId: "gpt-4o-2024-08-06",
      enabled: true,
      contextLength: 200000,
      maxOutputTokens: 16384,
      reasoningLevels: [],
      inputCost: 12,
      outputCost: 34,
      // Written back even though this form does not edit it. The form replaces
      // the whole model table, so a purpose that was not carried would be lost
      // on every save — and the purpose is declared on the model notes page,
      // so nobody would come here to set it again.
      purpose: "chat",
    });
  });

  it("trims ids and skips half-filled rows", () => {
    const { modelMapping } = rowsToPayload([
      newModelRow({ clientId: "  spaced  ", upstreamId: "  up  " }),
      newModelRow({ clientId: "no-upstream", upstreamId: "" }),
      newModelRow({ clientId: "", upstreamId: "no-client" }),
    ]);
    expect(modelMapping).toEqual({ spaced: "up" });
  });

  it("omits blank numeric fields so the schema defaults apply", () => {
    // Clearing a number input yields 0; forwarding that would fail
    // `ModelConfigSchema`'s positive() checks on contextLength/maxOutputTokens.
    const { modelConfigs } = rowsToPayload([
      newModelRow({ clientId: "m", upstreamId: "up", contextLength: 0, maxOutputTokens: 0 }),
    ]);
    // `reasoningLevels` is written even when empty, because an empty list is
    // how a model stops offering levels a vendor has withdrawn. It is not a
    // number, so "blank means let the default apply" does not apply to it.
    expect(modelConfigs.m).toEqual({
      clientId: "m",
      upstreamId: "up",
      enabled: true,
      reasoningLevels: [],
      // `purpose` is not a number, so "blank means let the default apply" does
      // not apply to it — it is always written, exactly like `reasoningLevels`.
      purpose: "chat",
    });
  });

  it("lets the last row win when a client model id is duplicated", () => {
    const { modelMapping } = rowsToPayload([
      newModelRow({ clientId: "dup", upstreamId: "first" }),
      newModelRow({ clientId: "dup", upstreamId: "second" }),
    ]);
    expect(modelMapping).toEqual({ dup: "second" });
  });
});

describe("duplicateClientIds", () => {
  it("reports only ids claimed more than once", () => {
    expect(
      duplicateClientIds([
        newModelRow({ clientId: "a" }),
        newModelRow({ clientId: "b" }),
        newModelRow({ clientId: "a" }),
      ]),
    ).toEqual(["a"]);
  });

  it("ignores empty rows", () => {
    expect(duplicateClientIds([newModelRow(), newModelRow()])).toEqual([]);
  });
});

describe("mergeFetchedModels", () => {
  it("adds unknown ids as identity mappings and keeps existing rows", () => {
    const rows = [newModelRow({ clientId: "existing", upstreamId: "up" })];
    const merged = mergeFetchedModels(rows, ["existing", "new-one"]);
    expect(merged.map((r) => r.clientId)).toEqual(["existing", "new-one"]);
    expect(merged[1].upstreamId).toBe("new-one");
  });

  it("does not re-add an id already used as an upstream name", () => {
    const rows = [newModelRow({ clientId: "alias", upstreamId: "real-model" })];
    expect(mergeFetchedModels(rows, ["real-model"])).toHaveLength(1);
  });

  it("applies caller defaults to the new rows", () => {
    const merged = mergeFetchedModels([], ["m"], { contextLength: 4096 });
    expect(merged[0].contextLength).toBe(4096);
  });
});

describe("model names containing a slash", () => {
  it("round-trips through rowsFromProvider and rowsToPayload unchanged", () => {
    const rows = rowsFromProvider(
      { "MiniMax/DeepSeek-Flash": "MiniMax/DeepSeek-Flash", "openai/gpt-4o": "openai/gpt-4o" },
      { "MiniMax/DeepSeek-Flash": { upstreamId: "MiniMax/DeepSeek-Flash", contextLength: 1000000 } },
    );
    expect(rows.map((r) => r.clientId)).toEqual(["MiniMax/DeepSeek-Flash", "openai/gpt-4o"]);
    const payload = rowsToPayload(rows);
    expect(Object.keys(payload.modelMapping)).toEqual(["MiniMax/DeepSeek-Flash", "openai/gpt-4o"]);
    expect(payload.modelMapping["MiniMax/DeepSeek-Flash"]).toBe("MiniMax/DeepSeek-Flash");
    expect(payload.modelConfigs["openai/gpt-4o"].clientId).toBe("openai/gpt-4o");
  });
});

describe("UI invariants for the model editor", () => {
  const editor = read("app/(admin)/admin/providers/ProviderModelsEditor.tsx");

  it("keys rows by the row id, never by the editable client model id", () => {
    expect(editor).toContain("key={row.id}");
    expect(editor).not.toMatch(/key=\{(client|row\.clientId)\}/);
  });

  it("renders every config column the schema stores", () => {
    // The editor used to be a table with a column per value, and this guard
    // matched the tuple array that listed them. It is now a block per model —
    // two lines, labelled inline — because eight columns is more than the edit
    // modal has width for, and a price you have to scroll sideways to find is a
    // price nobody sets. The claim is unchanged: a field the schema stores is a
    // field an operator can reach.
    for (const field of [
      "contextLength",
      "maxOutputTokens",
      "inputCost",
      "outputCost",
      "cachedInputCost",
      "cacheWriteCost",
    ]) {
      expect(editor, `${field} is stored but not editable`).toContain(field);
    }
    // The cache prices go through the blank-preserving shorthand field rather
    // than the required one, because here blank and zero are different answers.
    expect(editor, "the cache fields lost their blank state").toContain("allowBlank");
    expect(editor, "numeric fields no longer accept shorthand").toContain(
      "useNumericDraft",
    );
    // …and the block wraps instead of overflowing, which is the whole point of
    // the change: a narrow modal gets a taller row, not a hidden price column.
    expect(editor).toContain("flex flex-wrap");
    expect(editor, "the header row no longer names columns").not.toContain("<thead");
  });

  it("labels every field, because the header it used to carry is gone", () => {
    // Removing the header removed the only thing that said which id was the
    // vendor's. Two inputs reading `gpt-4o` and `gpt-4o-2024-08-06` with an
    // arrow between them are not distinguishable, and guessing wrong writes the
    // wrong upstream for a model that otherwise works.
    for (const key of [
      "admin.providers.create.clientModel",
      "admin.providers.create.upstreamModel",
      "admin.providers.create.contextLength",
      "admin.providers.create.maxOutput",
      "admin.providers.create.inputCost",
      "admin.providers.create.outputCost",
      "admin.providers.create.cachedInputCost",
      "admin.providers.create.cacheWriteCost",
    ]) {
      expect(editor, `${key} is rendered without a label`).toContain(key);
    }
    // The arrow was the thing that read as a flow rather than a mapping, and
    // with the labels present it is also redundant.
    expect(editor, "a bare arrow is doing the labelling's job").not.toMatch(
      /<span className="text-\[10px\] text-muted-foreground">→/,
    );
  });
});

describe("the edit modal persists model configs", () => {
  it("sends mapping + configs built from the same rows", () => {
    // The rows are turned into the body by the shared builder now, so the
    // assertion follows the work rather than the file it used to live in. The
    // point is unchanged: one `rowsToPayload` call feeds both halves, so they
    // cannot describe different model sets.
    const payload = read("lib/admin/provider-payload.ts");
    expect(payload).toContain("rowsToPayload(values.modelRows)");
    const form = read("app/(admin)/admin/providers/form/use-provider-form.ts");
    expect(form).toContain("rowsFromProvider(provider.modelMapping, provider.modelConfigs)");
  });

  it("lets PATCH accept modelConfigs", () => {
    // Parsed, not grepped. This used to assert the PATCH route's own file
    // mentioned three field names, which is a statement about the text: it
    // passed while the route was dropping two of the three, and it would have
    // failed the moment the shared schema replaced the hand-written copy. What
    // matters is whether a payload the editor builds survives the route's
    // schema, so the route's schema is what gets handed the payload.
    const route = read("app/api/admin/providers/[id]/route.ts");
    expect(route, "the PATCH route no longer takes model configs").toContain(
      "modelConfigs:",
    );
    const entry = PatchSchema.shape.modelConfigs.unwrap()._def.valueType;
    for (const [field, value] of Object.entries({
      contextLength: 128_000,
      inputCost: 1,
    })) {
      const parsed = entry.safeParse({
        upstreamId: "u",
        clientId: "c",
        [field]: value,
      });
      expect(parsed.success, `PATCH rejects ${field}`).toBe(true);
      if (!parsed.success) continue;
      expect(parsed.data).toHaveProperty(field);
    }
  });
});
