/**
 * tests/unit/models-dev-pricing.test.ts
 *
 * The assistant was telling the administrator "what should the price be?"
 * even though its prompt pointed at models.dev. Reading models.dev through
 * fetch_page cannot work (the catalogue is ~8 MB while a fetched page is capped
 * at 200 KB), so the lookup is a real tool now. These pin its matching,
 * provider filtering, cost/limit mapping and the proposal path that consumes it.
 */
import { describe, it, expect } from "vitest";

import {
  parseModelsDevCatalog,
  searchModelsDev,
  type ModelsDevCatalog,
} from "@/lib/assistant/models-dev";
import { toolDefinitions, executeTool } from "@/lib/assistant/tools";
import { toolDescription } from "@/lib/assistant/tool-text";
import { ADMIN_SYSTEM_PROMPT } from "@/lib/assistant/prompts";

const RAW = {
  providers: {
    minimax: {
      id: "minimax",
      name: "MiniMax",
      api: "https://api.minimax.io/v1",
      doc: "https://platform.minimax.io/docs",
      models: {
        "MiniMax-M4": {
          id: "MiniMax-M4",
          name: "MiniMax-M4",
          reasoning: true,
          reasoning_options: [
            { type: "effort", values: ["low", "medium", "high"] },
            { type: "toggle" },
          ],
          tool_call: true,
          structured_output: false,
          temperature: true,
          modalities: { input: ["text"], output: ["text"] },
          limit: { context: 1_000_000, output: 131_072 },
          cost: { input: 0.8, output: 3.1, cache_read: 0.05 },
          release_date: "2026-12-03",
          canonical_model_id: "minimax/MiniMax-M4",
        },
        "MiniMax-M3.1-Flash": {
          id: "MiniMax-M3.1-Flash",
          name: "MiniMax-M3.1-Flash",
          reasoning: true,
          limit: { context: 1_000_000, output: 131_072 },
          cost: { input: 0.15, output: 0.6, cache_read: 0.015 },
        },
      },
    },
    deepseek: {
      id: "deepseek",
      name: "DeepSeek",
      models: {
        "deepseek-flash": {
          id: "deepseek-flash",
          name: "DeepSeek Flash",
          reasoning: true,
          limit: { context: 1_000_000, output: 393_216 },
          cost: { input: 0.3, output: 1.2, cache_read: 0.006, cache_write: 0.05 },
        },
      },
    },
  },
};

const CATALOG = parseModelsDevCatalog(RAW) as ModelsDevCatalog;

describe("models.dev catalogue parsing and lookup", () => {
  it("accepts the catalog.json wrapper and the flat api.json provider map", () => {
    expect(parseModelsDevCatalog(RAW)?.providers.minimax.models["MiniMax-M4"]).toBeTruthy();
    const flat = parseModelsDevCatalog(RAW.providers);
    expect(flat?.providers.deepseek.models["deepseek-flash"]).toBeTruthy();
    expect(parseModelsDevCatalog({ nope: true })).toBeNull();
  });

  it("maps the fields the assistant needs into one compact result", () => {
    const [match] = searchModelsDev(CATALOG, "MiniMax-M4", { provider: "minimax" });
    expect(match.provider).toMatchObject({ id: "minimax", name: "MiniMax", doc: "https://platform.minimax.io/docs" });
    expect(match.model).toMatchObject({
      id: "MiniMax-M4",
      contextWindow: 1_000_000,
      maxOutput: 131_072,
      costUsdPerMillionTokens: { input: 0.8, output: 3.1, cacheRead: 0.05, cacheWrite: null },
      reasoning: { supported: true, levels: ["low", "medium", "high"], toggle: true },
      toolCall: true,
      structuredOutput: false,
      temperature: true,
      modalities: { input: ["text"], output: ["text"] },
      releaseDate: "2026-12-03",
    });
  });

  it("matches case-insensitively and with a vendor/model prefix", () => {
    const byLower = searchModelsDev(CATALOG, "minimax-m4");
    expect(byLower[0].model.id).toBe("MiniMax-M4");
    const byPrefix = searchModelsDev(CATALOG, "minimax/MiniMax-M4");
    expect(byPrefix[0].provider.id).toBe("minimax");
  });

  it("narrows by provider id or name", () => {
    const all = searchModelsDev(CATALOG, "flash");
    expect(all.map((m) => `${m.provider.id}/${m.model.id}`)).toEqual(
      expect.arrayContaining(["minimax/MiniMax-M3.1-Flash", "deepseek/deepseek-flash"]),
    );
    const ds = searchModelsDev(CATALOG, "flash", { provider: "DeepSeek" });
    expect(ds.map((m) => m.provider.id)).toEqual(["deepseek"]);
    const mm = searchModelsDev(CATALOG, "flash", { provider: "minimax" });
    expect(mm.every((m) => m.provider.id === "minimax")).toBe(true);
  });

  it("returns nothing for an unknown model rather than guessing", () => {
    expect(searchModelsDev(CATALOG, "definitely-not-a-model")).toEqual([]);
  });

  it("exposes cache_write when the vendor publishes it", () => {
    const [match] = searchModelsDev(CATALOG, "deepseek-flash");
    expect(match.model.costUsdPerMillionTokens.cacheWrite).toBe(0.05);
  });
});

describe("the pricing lookup is wired into the assistant", () => {
  it("is offered as a tool with both languages and parameter docs", () => {
    const def = toolDefinitions(false).find((t) => t.function.name === "lookup_model_pricing");
    expect(def).toBeTruthy();
    expect(def!.function.description).toContain("models.dev");
    expect(toolDescription("zh-CN", "lookup_model_pricing")).not.toContain("1 元 = 100 积分");
    expect(toolDescription("en", "lookup_model_pricing")).not.toContain("1 CNY = 100 credits");
    expect(toolDescription("zh-CN", "lookup_model_pricing")).toContain("不是货币");
    expect(toolDescription("en", "lookup_model_pricing")).toContain("not currency");
    expect(toolDescription("zh-CN", "lookup_model_pricing.model")).toBeTruthy();
    expect(toolDescription("en", "lookup_model_pricing.provider")).toBeTruthy();
  });

  it("rejects an empty model name before touching the network", async () => {
    const result = await executeTool(
      "lookup_model_pricing",
      JSON.stringify({ model: "   " }),
      { user: { id: "u", username: "u", role: "user", timezone: "shanghai" } } as never,
    );
    expect(result.ok).toBe(false);
    expect(result.content).toContain("lookup_model_pricing");
  });

  it("the prompt separates vendor currency prices from this deployment's credits", () => {
    expect(ADMIN_SYSTEM_PROMPT).toContain("lookup_model_pricing");
    expect(ADMIN_SYSTEM_PROMPT).toContain("不要把货币金额和积分画等号");
    expect(ADMIN_SYSTEM_PROMPT).not.toContain("1 元 = 100 积分");
    expect(ADMIN_SYSTEM_PROMPT).not.toMatch(/一个模型的实际价格、要不要开某个客户端接口/);
    expect(toolDescription("zh-CN", "ask_user")).not.toContain("这个模型的价格是多少");
    expect(toolDescription("zh-CN", "propose_provider_create")).not.toContain("先问用户定价是多少");
    expect(toolDescription("zh-CN", "propose_provider_create.modelConfigs")).toContain("不是货币");
  });

  it("provider creation accepts per-model prices and parameters", () => {
    const def = toolDefinitions(true).find((t) => t.function.name === "propose_provider_create");
    const params = def!.function.parameters as {
      properties?: Record<string, unknown>;
    };
    expect(params.properties?.modelConfigs).toBeTruthy();
    expect(toolDescription("zh-CN", "propose_provider_create.modelConfigs")).toContain("inputCost");
  });
});
