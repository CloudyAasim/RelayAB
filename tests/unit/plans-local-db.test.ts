/**
 * tests/unit/plans-local-db.test.ts
 *
 * A local plan's shape in the repository: what it requires, what it refuses,
 * and how it round-trips.
 *
 * The pool is validated against the providers that exist at save time, and the
 * unit of the pool is the `(provider, model)` pair — two providers serving the
 * same client model are two entries that must both survive a save.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { __resetDbForTest } from "@/lib/db/sqlite";
import {
  createPlan,
  getPlanById,
  PlanValidationError,
  updatePlan,
} from "@/lib/db/plans";
import { createProvider, deleteProvider } from "@/lib/db/providers";
import { isLocalPlan } from "@/lib/plans/types";

async function seedProviders() {
  const deepseek = await createProvider({
    name: "DeepSeek",
    kind: "openai",
    baseUrl: "https://deepseek.test/v1",
    apiKey: "sk-deepseek",
    modelMapping: { "deepseek-chat": "deepseek-v3" },
  });
  const glm = await createProvider({
    name: "GLM",
    kind: "openai",
    baseUrl: "https://glm.test/v1",
    apiKey: "sk-glm",
    modelMapping: { "deepseek-chat": "glm-4", "glm-4-flash": "glm-4-flash" },
  });
  return { deepseek, glm };
}

/** Run a call expected to be refused and return the joined validation issues. */
async function issuesOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof PlanValidationError) return err.issues.join(" | ");
    throw err;
  }
  throw new Error("expected PlanValidationError");
}

async function expectValidation(promise: Promise<unknown>, fragment: string) {
  expect(await issuesOf(promise)).toContain(fragment);
}

describe("local plans in the repository", () => {
  beforeEach(() => {
    __resetDbForTest();
  });

  it("creates a local plan with no vendor address or credential", async () => {
    const { deepseek, glm } = await seedProviders();
    const created = await createPlan({
      name: "网页翻译",
      kind: "local",
      localModel: "web-translate",
      pool: [
        { providerId: deepseek.id, model: "deepseek-chat" },
        { providerId: glm.id, model: "deepseek-chat", weight: 2 },
      ],
    });

    expect(created.kind).toBe("local");
    expect(isLocalPlan(created)).toBe(true);
    expect(created.baseUrl).toBe("");
    expect(created.encryptedApiKey).toBe("");
    expect(created.upstreams).toEqual([]);
    expect(created.localModel).toBe("web-translate");
    expect(created.localType).toBe("translation");
    expect(created.pool).toHaveLength(2);
    expect(created.pool![0]).toMatchObject({
      providerId: deepseek.id,
      model: "deepseek-chat",
      weight: 1,
    });
    expect(created.pool![1]).toMatchObject({
      providerId: glm.id,
      model: "deepseek-chat",
      weight: 2,
    });
    expect(created.pool![0].id).not.toBe(created.pool![1].id);

    // Read back: every local field survives the JSON columns and rowToPlan.
    const stored = await getPlanById(created.id);
    expect(stored).toEqual(created);
  });

  it("keeps slashes in localModel and in the pool's upstream model", async () => {
    // Providers such as OpenRouter publish ids like `openai/gpt-4o`. A slash
    // is an ordinary character in a model name and must survive save and read.
    const provider = await createProvider({
      name: "OpenRouter",
      kind: "openai",
      baseUrl: "https://openrouter.test/v1",
      apiKey: "sk-or",
      modelMapping: { "MiniMax/DeepSeek-Flash": "MiniMax/DeepSeek-Flash" },
    });
    const created = await createPlan({
      name: "slash",
      kind: "local",
      localModel: "vendor/translate-v1",
      pool: [{ providerId: provider.id, model: "MiniMax/DeepSeek-Flash" }],
    });
    expect(created.localModel).toBe("vendor/translate-v1");
    expect(created.pool![0].model).toBe("MiniMax/DeepSeek-Flash");
    expect((await getPlanById(created.id))?.localModel).toBe("vendor/translate-v1");

    const updated = await updatePlan(created.id, {
      localModel: "a/b/c",
      pool: [{ id: created.pool![0].id, providerId: provider.id, model: "MiniMax/DeepSeek-Flash", weight: 2 }],
    });
    expect(updated!.localModel).toBe("a/b/c");
    expect(updated!.pool![0].model).toBe("MiniMax/DeepSeek-Flash");
    expect((await getPlanById(created.id))?.localModel).toBe("a/b/c");
  });

  it("refuses a local plan without a model name", async () => {
    const { deepseek } = await seedProviders();
    await expectValidation(
      createPlan({
        name: "x",
        kind: "local",
        localModel: "   ",
        pool: [{ providerId: deepseek.id, model: "deepseek-chat" }],
      }),
      "localModel is required",
    );
  });

  it("refuses an empty pool, an unknown provider, and a model the provider does not serve", async () => {
    const { deepseek } = await seedProviders();
    await expectValidation(
      createPlan({ name: "x", kind: "local", localModel: "m", pool: [] }),
      "pool must contain at least one",
    );
    await expectValidation(
      createPlan({
        name: "x",
        kind: "local",
        localModel: "m",
        pool: [{ providerId: "no-such-provider", model: "deepseek-chat" }],
      }),
      "does not exist",
    );
    await expectValidation(
      createPlan({
        name: "x",
        kind: "local",
        localModel: "m",
        pool: [{ providerId: deepseek.id, model: "not-served" }],
      }),
      "does not serve model",
    );
  });

  it("refuses the same provider/model pair twice and duplicate entry ids", async () => {
    const { deepseek, glm } = await seedProviders();
    await expectValidation(
      createPlan({
        name: "x",
        kind: "local",
        localModel: "m",
        pool: [
          { providerId: deepseek.id, model: "deepseek-chat" },
          { providerId: deepseek.id, model: "deepseek-chat" },
        ],
      }),
      "appears in the pool twice",
    );
    await expectValidation(
      createPlan({
        name: "x",
        kind: "local",
        localModel: "m",
        pool: [
          { id: "same", providerId: deepseek.id, model: "deepseek-chat" },
          { id: "same", providerId: glm.id, model: "deepseek-chat" },
        ],
      }),
      'id "same" is already used',
    );
  });

  it("refuses a pool whose entries are all parked (weight 0)", async () => {
    const { deepseek, glm } = await seedProviders();
    await expectValidation(
      createPlan({
        name: "x",
        kind: "local",
        localModel: "m",
        pool: [
          { providerId: deepseek.id, model: "deepseek-chat", weight: 0 },
          { providerId: glm.id, model: "deepseek-chat", weight: -1 },
        ],
      }),
      "weight above 0",
    );
  });

  it("keeps a parked entry alongside an active one", async () => {
    const { deepseek, glm } = await seedProviders();
    const plan = await createPlan({
      name: "x",
      kind: "local",
      localModel: "m",
      pool: [
        { providerId: deepseek.id, model: "deepseek-chat", weight: 0 },
        { providerId: glm.id, model: "deepseek-chat", weight: 1 },
      ],
    });
    expect(plan.pool![0].weight).toBe(0);
    expect(plan.pool![1].weight).toBe(1);
  });

  it("updates localModel and pool on a local plan", async () => {
    const { deepseek, glm } = await seedProviders();
    const plan = await createPlan({
      name: "x",
      kind: "local",
      localModel: "first",
      pool: [{ providerId: deepseek.id, model: "deepseek-chat" }],
    });
    const updated = await updatePlan(plan.id, {
      localModel: "second",
      pool: [
        { id: plan.pool![0].id, providerId: deepseek.id, model: "deepseek-chat", weight: 3 },
        { providerId: glm.id, model: "glm-4-flash", weight: 1 },
      ],
    });
    expect(updated!.localModel).toBe("second");
    expect(updated!.pool).toHaveLength(2);
    expect(updated!.pool![0]).toMatchObject({ id: plan.pool![0].id, weight: 3 });
    expect(updated!.pool![1]).toMatchObject({ model: "glm-4-flash", weight: 1 });
  });

  it("adds a new pool row even when an existing row already uses the generated id", async () => {
    // Deleting the first pool entry leaves the second as `pool-1`. A newly
    // added row has no id and used to be assigned `pool-<index>`, which for
    // index 1 collides with that surviving `pool-1` — the save then failed
    // with a generic "bad request" and the operator could not add rows.
    const { deepseek, glm } = await seedProviders();
    const plan = await createPlan({
      name: "x",
      kind: "local",
      localModel: "m",
      pool: [{ id: "pool-1", providerId: deepseek.id, model: "deepseek-chat" }],
    });
    const updated = await updatePlan(plan.id, {
      pool: [
        { id: "pool-1", providerId: deepseek.id, model: "deepseek-chat" },
        { providerId: glm.id, model: "glm-4-flash" },
      ],
    });
    expect(updated!.pool).toHaveLength(2);
    const ids = updated!.pool!.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(updated!.pool![0].id).toBe("pool-1");
    expect(updated!.pool![1]).toMatchObject({ providerId: glm.id, model: "glm-4-flash" });

    // An explicit id repeated by the caller is still refused.
    await expectValidation(
      updatePlan(plan.id, {
        pool: [
          { id: "same", providerId: deepseek.id, model: "deepseek-chat" },
          { id: "same", providerId: glm.id, model: "glm-4-flash" },
        ],
      }),
      'id "same" is already used',
    );
  });

  it("does not re-validate the stored pool on an unrelated patch", async () => {
    const { deepseek } = await seedProviders();
    const plan = await createPlan({
      name: "x",
      kind: "local",
      localModel: "m",
      pool: [{ providerId: deepseek.id, model: "deepseek-chat" }],
    });
    // The provider disappears after the plan was saved; a rename must still work.
    await deleteProvider(deepseek.id);
    const renamed = await updatePlan(plan.id, { name: "renamed" });
    expect(renamed!.name).toBe("renamed");
    expect(renamed!.pool).toHaveLength(1);
  });

  it("stores the local service type and per-model forced request parameters", async () => {
    const { deepseek, glm } = await seedProviders();
    const created = await createPlan({
      name: "快速翻译",
      kind: "local",
      localType: "general",
      localModel: "fast-translate",
      pool: [
        {
          providerId: deepseek.id,
          model: "deepseek-chat",
          parameters: {
            reasoning_effort: "low",
            thinking: { type: "disabled" },
            temperature: 0.2,
            top_p: 0.8,
            max_tokens: 1024,
            extra_body: { thinking: { type: "disabled" } },
          },
        },
        {
          providerId: glm.id,
          model: "deepseek-chat",
          parameters: { reasoning_effort: "none" },
        },
      ],
    });
    expect(created.localType).toBe("general");
    expect(created.pool![0].parameters).toEqual({
      reasoning_effort: "low",
      thinking: { type: "disabled" },
      temperature: 0.2,
      top_p: 0.8,
      max_tokens: 1024,
      extra_body: { thinking: { type: "disabled" } },
    });
    expect(created.pool![1].parameters).toEqual({ reasoning_effort: "none" });

    const stored = await getPlanById(created.id);
    expect(stored).toEqual(created);

    const updated = await updatePlan(created.id, {
      localType: "translation",
      pool: [
        {
          id: created.pool![0].id,
          providerId: deepseek.id,
          model: "deepseek-chat",
          parameters: { thinking: { type: "disabled" } },
        },
        {
          id: created.pool![1].id,
          providerId: glm.id,
          model: "deepseek-chat",
          parameters: { reasoning_effort: "low" },
        },
      ],
    });
    expect(updated!.localType).toBe("translation");
    expect(updated!.pool![0].parameters).toEqual({ thinking: { type: "disabled" } });
    expect(updated!.pool![1].parameters).toEqual({ reasoning_effort: "low" });
    expect((await getPlanById(created.id))!.pool![1].parameters).toEqual({
      reasoning_effort: "low",
    });

    // Omitting the pool keeps each model's stored parameters.
    const renamed = await updatePlan(created.id, { name: "改名" });
    expect(renamed!.localType).toBe("translation");
    expect(renamed!.pool![0].parameters).toEqual({ thinking: { type: "disabled" } });
    expect(renamed!.pool![1].parameters).toEqual({ reasoning_effort: "low" });

    // Saving the pool without parameters clears that model's forced parameters.
    const cleared = await updatePlan(created.id, {
      pool: [
        { id: created.pool![0].id, providerId: deepseek.id, model: "deepseek-chat" },
        { id: created.pool![1].id, providerId: glm.id, model: "deepseek-chat" },
      ],
    });
    expect(cleared!.pool![0].parameters).toBeUndefined();
    expect(cleared!.pool![1].parameters).toBeUndefined();
  });

  it("refuses an unknown local type, malformed parameters, and protected request fields", async () => {
    const { deepseek } = await seedProviders();
    await expectValidation(
      createPlan({
        name: "x",
        kind: "local",
        localType: "unknown" as never,
        localModel: "m",
        pool: [{ providerId: deepseek.id, model: "deepseek-chat" }],
      }),
      "localType must be one of",
    );
    await expectValidation(
      createPlan({
        name: "x",
        kind: "local",
        localModel: "m",
        pool: [
          {
            providerId: deepseek.id,
            model: "deepseek-chat",
            parameters: { max_tokens: 0 },
          },
        ],
      }),
      "max_tokens must be a positive integer",
    );
    await expectValidation(
      createPlan({
        name: "x",
        kind: "local",
        localModel: "m",
        pool: [
          {
            providerId: deepseek.id,
            model: "deepseek-chat",
            parameters: { model: "other-model" },
          },
        ],
      }),
      'parameters cannot override "model"',
    );
    await expectValidation(
      createPlan({
        name: "x",
        kind: "local",
        localModel: "m",
        pool: [
          {
            providerId: deepseek.id,
            model: "deepseek-chat",
            parameters: { reasoning_effort: "low", stream: true },
          },
        ],
      }),
      'parameters cannot override "stream"',
    );
  });

  it("switches a passthrough plan to local and back, enforcing each shape's requirements", async () => {
    const { deepseek } = await seedProviders();
    const passthrough = await createPlan({
      name: "sub",
      baseUrl: "https://vendor.test",
      apiKey: "vendor-key",
    });

    // Without the local fields the switch is refused.
    await expectValidation(updatePlan(passthrough.id, { kind: "local" }), "localModel is required");

    const local = await updatePlan(passthrough.id, {
      kind: "local",
      localModel: "web-translate",
      pool: [{ providerId: deepseek.id, model: "deepseek-chat" }],
    });
    expect(local!.kind).toBe("local");
    expect(local!.baseUrl).toBe("");
    expect(local!.encryptedApiKey).toBe("");
    expect(local!.upstreams).toEqual([]);

    // Going back needs both a fresh address and a fresh key.
    const backIssues = await issuesOf(updatePlan(local!.id, { kind: "minimax" }));
    expect(backIssues).toContain("baseUrl is required when switching a local plan back to passthrough");
    expect(backIssues).toContain("apiKey is required when switching a local plan back to passthrough");

    const back = await updatePlan(local!.id, {
      kind: "minimax",
      baseUrl: "https://api.minimax.io",
      apiKey: "vendor-key-2",
    });
    expect(back!.kind).toBe("minimax");
    expect(back!.baseUrl).toBe("https://api.minimax.io");
    expect(back!.encryptedApiKey).not.toBe("");
    expect(back!.localModel).toBe("");
    expect(back!.pool).toEqual([]);
  });
});
