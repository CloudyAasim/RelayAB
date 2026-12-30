/**
 * tests/unit/assistant-provider-active-mode.test.ts
 *
 * Per-interface parameter rules (`textSpecs`) only execute in custom mode.
 * Preset mode routes by declared upstream dialect and passthrough forwards
 * everything untouched, so rules stored under either would look configured and
 * never run.
 *
 * Three things have to hold:
 *
 *  - the tool can switch the mode (`protocolMode` reaches the patch);
 *  - writing rules while the resulting mode is not custom is reported *before*
 *    the administrator approves, not discovered as "the config did nothing";
 *  - the diff shows the mode change on both sides.
 */
import { describe, it, expect, beforeEach } from "vitest";

import { __resetDbForTest } from "@/lib/db/sqlite";
import { createProvider, getProviderById } from "@/lib/db/providers";
import { createUser } from "@/lib/db/users";
import { executeTool, type ToolResult } from "@/lib/assistant/tools";
import { createSecureKeyRequest, storeSecureKeySecret } from "@/lib/db/assistant-secure-keys";
import { renderProviderDiff } from "@/lib/assistant/diff";
import { protocolPreset } from "@/lib/protocol/text-protocols";
import type { Provider } from "@/lib/db/types";

const CHAT_RULE = protocolPreset("openai-chat");

/** The proposals carry a user id that has to exist: the row has a foreign key. */
let adminId = "";

function propose(args: Record<string, unknown>): Promise<ToolResult> {
  return executeTool(
    "propose_provider_update",
    JSON.stringify({ summary: "测试", ...args }),
    { user: { id: adminId, role: "admin" } } as never,
  );
}

async function proposeCreate(args: Record<string, unknown>): Promise<ToolResult> {
  const slot = await createSecureKeyRequest({ userId: adminId, label: "测试密钥" });
  if (!slot.ok) throw new Error(slot.message);
  const stored = await storeSecureKeySecret({
    id: slot.value.id,
    userId: adminId,
    secret: "sk-active-mode",
  });
  if (!stored.ok) throw new Error(stored.message);
  return executeTool(
    "propose_provider_create",
    JSON.stringify({ summary: "测试", apiKeyRef: slot.value.id, ...args }),
    { user: { id: adminId, role: "admin" } } as never,
  );
}

/** The payload handed back to the model, which is what it acts on. */
function payload(result: ToolResult): Record<string, unknown> {
  return JSON.parse(result.content) as Record<string, unknown>;
}

async function providerWith(
  rules: number,
  protocolMode: "preset" | "custom" | "passthrough" = "preset",
) {
  return createProvider({
    name: "Agnes",
    kind: "openai",
    apiKey: "sk-upstream",
    protocolMode,
    upstreamDialects: protocolMode === "preset" ? ["chat"] : [],
    modelMapping: { "agnes-3": "agnes-3" },
    textSpecs: rules > 0 ? [JSON.stringify(CHAT_RULE)] : [],
  });
}

beforeEach(async () => {
  __resetDbForTest();
  const admin = await createUser({ username: "admin", password: "pw-123456", role: "admin" });
  adminId = admin.id;
});

describe("switching the rule set", () => {
  it("is written into the proposal when the provider already has rules", async () => {
    const provider = await providerWith(1, "preset");

    const result = await propose({ providerId: provider.id, protocolMode: "custom" });
    expect(result.ok).toBe(true);
    expect(payload(result).status).not.toBe("needs_attention");

    const stored = await getProviderById(provider.id);
    // A proposal by definition writes nothing; approving does.
    expect(stored?.protocolMode).toBe("preset");

    const diff = String(payload(result).diff ?? "");
    expect(diff).toContain("协议模式：");
    expect(diff).toContain("- preset");
    expect(diff).toContain("+ custom");
    expect(diff).toContain("1 条参数规则将参与改写上游请求");
  });

  it("says the rules stop executing when leaving custom mode", async () => {
    const provider = await providerWith(1, "custom");

    const result = await propose({ providerId: provider.id, protocolMode: "passthrough" });
    expect(payload(result).status).not.toBe("needs_attention");
    const diff = String(payload(result).diff ?? "");
    expect(diff).toContain("- custom");
    expect(diff).toContain("+ passthrough");
    expect(diff).toContain("将不执行");
    expect(diff).toContain("规则仍保留");
  });
});

describe("writing rules the engine will not read", () => {
  it("is reported rather than silently saved", async () => {
    const provider = await providerWith(0, "preset");

    const result = await propose({ providerId: provider.id, textSpecs: [CHAT_RULE] });
    const body = payload(result);
    expect(body.status).toBe("needs_attention");
    expect(String(body.message)).toContain("preset");
    expect(String(body.message)).toContain("不会执行");
  });

  it("is reported for passthrough too", async () => {
    const provider = await providerWith(0, "passthrough");

    const result = await propose({ providerId: provider.id, textSpecs: [CHAT_RULE] });
    const body = payload(result);
    expect(body.status).toBe("needs_attention");
    expect(String(body.message)).toContain("passthrough");
  });

  it("is not reported when the same proposal switches the mode too", async () => {
    const provider = await providerWith(0, "preset");

    const result = await propose({
      providerId: provider.id,
      textSpecs: [CHAT_RULE],
      protocolMode: "custom",
    });
    expect(payload(result).status).not.toBe("needs_attention");
  });
});

describe("creating a provider with the full parameter set", () => {
  const base = {
    name: "Vendor",
    modelMapping: { "vendor-1": "vendor-1" },
    // New models are written at 0/0, which trips the free-model gate. This
    // suite is about the rule set, so every create confirms the pricing.
    confirmFindings: ["all_zero:vendor-1"],
  };

  it("writes the rules, the routes and the headers in one proposal", async () => {
    const result = await proposeCreate({
      ...base,
      baseUrl: "https://api.vendor.example/v1",
      protocolMode: "preset",
      upstreamDialects: ["chat", "anthropic"],
      anthropicBaseUrl: "https://api.vendor.example/anthropic",
      headers: { "api-version": "2024-08-01-preview" },
    });
    expect(result.ok).toBe(true);
    const body = payload(result);
    expect(body.status).toBe("pending");
    const diff = String(body.diff);
    expect(diff).toContain("protocolMode");
    expect(diff).toContain("upstreamDialects");
    expect(diff).toContain("api-version: 2024-08-01-preview");
    expect(diff).toContain("anthropicBaseUrl");
  });

  it("implies custom mode when textSpecs are provided", async () => {
    const result = await proposeCreate({ ...base, textSpecs: [CHAT_RULE] });
    expect(result.ok).toBe(true);
    const body = payload(result);
    expect(body.status).toBe("pending");
    expect(String(body.diff)).toContain("textSpecs：openai-chat");
  });

  it("refuses rules that the created provider would never read", async () => {
    const result = await proposeCreate({
      name: base.name,
      textSpecs: [CHAT_RULE],
      protocolMode: "preset",
    });
    const body = payload(result);
    expect(body.status).toBe("needs_attention");
    expect(String(body.message)).toContain("不会执行");
  });

  it("defaults an empty upstream dialect list for preset mode to chat", async () => {
    const result = await proposeCreate({
      name: base.name,
      protocolMode: "preset",
      upstreamDialects: [],
    });
    expect(result.ok).toBe(true);
    const body = payload(result);
    expect(body.status).toBe("pending");
    expect(String(body.diff)).toContain("upstreamDialects");
  });
});

describe("the diff shows the protocol mode change", () => {
  const base = {
    id: "p1",
    name: "Agnes",
    modelMapping: {},
    modelConfigs: {},
    textSpecs: [JSON.stringify(CHAT_RULE)],
    protocolMode: "preset",
    upstreamDialects: ["chat"],
    surfaceRoutes: [],
  } as unknown as Provider;

  it("names both sides and counts the rules", () => {
    const diff = renderProviderDiff({ ...base }, { protocolMode: "custom" }, "s");
    expect(diff).toContain("协议模式：");
    expect(diff).toContain("- preset");
    expect(diff).toContain("+ custom");
    expect(diff).toContain("1 条参数规则将参与改写上游请求");
  });

  it("counts the rules the proposal creates, not the ones already stored", () => {
    const diff = renderProviderDiff(
      { ...base, textSpecs: [], protocolMode: "custom" } as unknown as Provider,
      { protocolMode: "custom", textSpecs: [JSON.stringify(CHAT_RULE)] },
      "s",
    );
    expect(diff).toContain("参数规则（仅自定义模式生效，按兼容接口）：");
  });

  it("is absent when the patch does not touch the mode", () => {
    const diff = renderProviderDiff({ ...base }, { enabled: false }, "s");
    expect(diff).not.toContain("协议模式：");
  });
});
