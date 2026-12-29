/**
 * tests/unit/plans-libretranslate-db.test.ts
 *
 * LibreTranslate is a native HTTP service, not a chat-model pool: stored as a
 * local plan with `localType: "libretranslate"`, using the existing base_url /
 * encrypted_api_key columns, with no localModel or pool.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createPlan, getPlanById, PlanValidationError, toPublicPlan, updatePlan } from "@/lib/db/plans";
import { decryptSecret } from "@/lib/crypto/secrets";
import { createProvider } from "@/lib/db/providers";
import { isLibreTranslatePlan } from "@/lib/plans/types";

async function issuesOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof PlanValidationError) return err.issues.join(" | ");
    throw err;
  }
  throw new Error("expected PlanValidationError");
}

describe("LibreTranslate local plans in the repository", () => {
  beforeEach(() => {
    __resetDbForTest();
  });

  it("creates a LibreTranslate service with an upstream address and optional encrypted key", async () => {
    const created = await createPlan({
      name: "LibreTranslate",
      kind: "local",
      localType: "libretranslate",
      baseUrl: "https://lt.example.com/",
      apiKey: "lt-upstream-key",
    });

    expect(created.kind).toBe("local");
    expect(created.localType).toBe("libretranslate");
    expect(isLibreTranslatePlan(created)).toBe(true);
    expect(created.baseUrl).toBe("https://lt.example.com");
    expect(created.encryptedApiKey).not.toBe("");
    expect(decryptSecret(created.encryptedApiKey)).toBe("lt-upstream-key");
    expect(created.localModel).toBe("");
    expect(created.pool).toEqual([]);
    expect(created.upstreams).toEqual([]);
    expect(toPublicPlan(created).hasApiKey).toBe(true);

    const stored = await getPlanById(created.id);
    expect(stored).toEqual(created);
  });

  it("allows an instance without an upstream API key", async () => {
    const created = await createPlan({
      name: "Self-hosted LT",
      kind: "local",
      localType: "libretranslate",
      baseUrl: "http://127.0.0.1:5000",
    });
    expect(created.encryptedApiKey).toBe("");
    expect(toPublicPlan(created).hasApiKey).toBe(false);
  });

  it("refuses a missing, malformed or non-http upstream address", async () => {
    expect(
      await issuesOf(
        createPlan({ name: "lt", kind: "local", localType: "libretranslate" }),
      ),
    ).toContain("baseUrl is required");
    expect(
      await issuesOf(
        createPlan({
          name: "lt",
          kind: "local",
          localType: "libretranslate",
          baseUrl: "not a url",
        }),
      ),
    ).toContain("not a valid URL");
    expect(
      await issuesOf(
        createPlan({
          name: "lt",
          kind: "local",
          localType: "libretranslate",
          baseUrl: "ftp://lt.example.com",
        }),
      ),
    ).toContain("http or https");
    expect(
      await issuesOf(
        createPlan({
          name: "lt",
          kind: "local",
          localType: "libretranslate",
          baseUrl: "https://lt.example.com?x=1",
        }),
      ),
    ).toContain("query or fragment");
  });

  it("keeps the stored key on rename and replaces it only when a new one is sent", async () => {
    const plan = await createPlan({
      name: "lt",
      kind: "local",
      localType: "libretranslate",
      baseUrl: "https://lt.example.com",
      apiKey: "first-key",
    });
    const renamed = await updatePlan(plan.id, { name: "renamed" });
    expect(renamed!.name).toBe("renamed");
    expect(renamed!.baseUrl).toBe("https://lt.example.com");
    expect(decryptSecret(renamed!.encryptedApiKey)).toBe("first-key");

    const moved = await updatePlan(plan.id, {
      baseUrl: "https://lt2.example.com",
      apiKey: "second-key",
    });
    expect(moved!.baseUrl).toBe("https://lt2.example.com");
    expect(decryptSecret(moved!.encryptedApiKey)).toBe("second-key");
    expect(toPublicPlan(moved!).hasApiKey).toBe(true);
  });

  it("switches between a pool service and LibreTranslate, clearing the other shape's fields", async () => {
    const provider = await createProvider({
      name: "DeepSeek",
      kind: "openai",
      baseUrl: "https://ds.test/v1",
      apiKey: "sk-ds",
      modelMapping: { "deepseek-chat": "deepseek-v3" },
    });
    const poolPlan = await createPlan({
      name: "pool",
      kind: "local",
      localType: "translation",
      localModel: "web-translate",
      pool: [{ providerId: provider.id, model: "deepseek-chat" }],
    });

    // Switching to LibreTranslate needs an upstream address and clears pool fields.
    expect(await issuesOf(updatePlan(poolPlan.id, { localType: "libretranslate" }))).toContain(
      "baseUrl is required",
    );
    const libre = await updatePlan(poolPlan.id, {
      localType: "libretranslate",
      baseUrl: "https://lt.example.com",
    });
    expect(libre!.localType).toBe("libretranslate");
    expect(libre!.baseUrl).toBe("https://lt.example.com");
    expect(libre!.localModel).toBe("");
    expect(libre!.pool).toEqual([]);

    // Switching back needs a model name and a pool again.
    expect(
      await issuesOf(updatePlan(poolPlan.id, { localType: "translation" })),
    ).toContain("localModel is required");
    const back = await updatePlan(poolPlan.id, {
      localType: "translation",
      localModel: "web-translate",
      pool: [{ providerId: provider.id, model: "deepseek-chat" }],
    });
    expect(back!.baseUrl).toBe("");
    expect(back!.encryptedApiKey).toBe("");
    expect(back!.localModel).toBe("web-translate");
    expect(back!.pool).toHaveLength(1);
  });

  it("switches a passthrough plan to LibreTranslate and back", async () => {
    const sub = await createPlan({
      name: "sub",
      kind: "minimax",
      baseUrl: "https://api.minimax.io",
      apiKey: "vendor-key",
    });
    const libre = await updatePlan(sub.id, {
      kind: "local",
      localType: "libretranslate",
      baseUrl: "https://lt.example.com",
      apiKey: "lt-key",
    });
    expect(libre!.kind).toBe("local");
    expect(libre!.localType).toBe("libretranslate");
    expect(libre!.baseUrl).toBe("https://lt.example.com");
    expect(decryptSecret(libre!.encryptedApiKey)).toBe("lt-key");

    expect(await issuesOf(updatePlan(sub.id, { kind: "minimax" }))).toContain(
      "baseUrl is required when switching a local plan back to passthrough",
    );
    const back = await updatePlan(sub.id, {
      kind: "minimax",
      baseUrl: "https://api.minimax.io",
      apiKey: "vendor-2",
    });
    expect(back!.kind).toBe("minimax");
    expect(back!.localType).toBeUndefined();
    expect(back!.localModel).toBe("");
  });
});
