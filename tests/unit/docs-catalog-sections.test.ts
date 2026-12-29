/**
 * The docs model catalogue lists everything an account may use: chat and media
 * models, search services, other providers (local plans) and subscription
 * plans. The latter three must follow the account's grants, and plans are shown
 * by name only rather than their bundled models.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createProvider } from "@/lib/db/providers";
import { createPlan } from "@/lib/db/plans";
import { createSearchProvider } from "@/lib/db/search-providers";
import { buildModelCatalog } from "@/lib/docs/catalog";

const CATALOG_VIEW = readFileSync(
  join(process.cwd(), "src", "components", "docs", "ModelCatalog.tsx"),
  "utf-8",
);

async function seed() {
  const provider = await createProvider({
    name: "DeepSeek",
    kind: "openai",
    baseUrl: "https://ds.test/v1",
    apiKey: "sk-ds",
    modelMapping: { "deepseek-chat": "deepseek-v3" },
  });
  const localPlan = await createPlan({
    name: "Translate-Free",
    kind: "local",
    localModel: "translate-free",
    localType: "translation",
    pool: [{ providerId: provider.id, model: "deepseek-chat" }],
  });
  const subscription = await createPlan({
    name: "MiniMax 订阅",
    baseUrl: "https://api.minimax.io",
    apiKey: "sk-minimax",
  });
  const searchAllowed = await createSearchProvider({
    name: "SearXNG",
    kind: "searxng",
    baseUrl: "https://searx.test",
    creditsPerCall: 2,
  });
  const searchOther = await createSearchProvider({
    name: "Tavily",
    kind: "tavily",
    baseUrl: "https://tavily.test",
    apiKey: "sk-tavily",
    creditsPerCall: 3,
  });
  return { provider, localPlan, subscription, searchAllowed, searchOther };
}

describe("docs catalogue includes search, other providers and plans", () => {
  beforeEach(() => {
    __resetDbForTest();
  });

  it("lists only the search services and plans the account was granted", async () => {
    const { localPlan, subscription, searchAllowed } = await seed();
    const cat = await buildModelCatalog({
      allowedPlanIds: [localPlan.id, subscription.id],
      allowedSearchProviders: [searchAllowed.serviceId],
    });

    expect(cat.searchServices).toEqual([
      {
        id: searchAllowed.serviceId,
        name: "SearXNG",
        kind: "searxng",
        creditsPerCall: 2,
      },
    ]);
    expect(cat.otherProviders).toEqual([
      {
        id: localPlan.id,
        name: "Translate-Free",
        localModel: "translate-free",
        localType: "translation",
      },
    ]);
    // Subscription plans are presence only; the local plan is "其它", not a
    // subscription plan.
    expect(cat.plans).toEqual([
      { id: subscription.id, name: "MiniMax 订阅", kind: "minimax" },
    ]);
    // Local plan models remain present in models for callers that consume
    // the flat list, carrying planId so the docs view can separate them.
    expect(cat.models.find((m) => m.id === "translate-free")?.planId).toBe(localPlan.id);
  });

  it("shows none of those when the account has no grants", async () => {
    await seed();
    const cat = await buildModelCatalog({
      allowedPlanIds: [],
      allowedSearchProviders: [],
    });
    expect(cat.searchServices).toEqual([]);
    expect(cat.otherProviders).toEqual([]);
    expect(cat.plans).toEqual([]);
  });

  it("unscoped catalog includes every usable search service and enabled plan", async () => {
    const { localPlan, subscription, searchAllowed, searchOther } = await seed();
    const cat = await buildModelCatalog();
    expect(cat.searchServices.map((s) => s.id).sort()).toEqual(
      [searchAllowed.serviceId, searchOther.serviceId].sort(),
    );
    expect(cat.otherProviders.map((p) => p.id)).toEqual([localPlan.id]);
    expect(cat.plans.map((p) => p.id)).toEqual([subscription.id]);
  });

  it("renders the catalogue with docs-style cards and all sections", () => {
    expect(CATALOG_VIEW).toContain("CardHeader");
    expect(CATALOG_VIEW).toContain("docs.catalog.searchServices");
    expect(CATALOG_VIEW).toContain("docs.catalog.otherProviders");
    expect(CATALOG_VIEW).toContain("docs.catalog.plans");
    // Group descriptions and the provider list were removed on purpose.
    for (const key of [
      "docs.catalog.groupMediaDesc",
      "docs.catalog.groupSearchDesc",
      "docs.catalog.groupOtherDesc",
      "docs.catalog.groupPlansDesc",
      "docs.catalog.providerGroup",
    ]) {
      expect(CATALOG_VIEW).not.toContain(key);
    }
    // Local-plan models are rendered under 其它, not as ordinary chat models.
    expect(CATALOG_VIEW).toContain("m.kind === \"chat\" && !m.planId");
  });
});
