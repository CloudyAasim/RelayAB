/**
 * tests/unit/assistant-provider-create-pricing.test.ts
 *
 * Creating a provider used to always write every model at 0/0 and then get
 * stopped by its own free-model gate — which is what pushed the assistant into
 * asking the user for prices. `modelConfigs` on create lets it carry the
 * prices it looked up on models.dev / the vendor's pricing page in the same
 * proposal, so the gate only fires when a price truly could not be found.
 */
import { describe, it, expect, beforeEach } from "vitest";

import { executeTool } from "@/lib/assistant/tools";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import type { User } from "@/lib/db/types";
import { getAssistantAction, listAssistantActions } from "@/lib/db/assistant";
import { createSecureKeyRequest, storeSecureKeySecret } from "@/lib/db/assistant-secure-keys";

describe("assistant: provider creation carries looked-up prices", () => {
  let admin: User;

  beforeEach(async () => {
    __resetDbForTest();
    admin = (await createUser({
      username: "pricing-admin",
      password: "correct horse battery",
      displayName: "pricing-admin",
      role: "admin",
    }))!;
  });

  const ctx = () => ({ user: { ...admin, timezone: "shanghai" as const } }) as never;

  async function issueKey(): Promise<string> {
    const slot = await createSecureKeyRequest({ userId: admin.id, label: "测试密钥" });
    if (!slot.ok) throw new Error(slot.message);
    await storeSecureKeySecret({ id: slot.value.id, userId: admin.id, secret: "sk-pricing" });
    return slot.value.id;
  }

  it("accepts modelConfigs and does not trip the free-model gate when prices are filled", async () => {
    const result = await executeTool(
      "propose_provider_create",
      JSON.stringify({
        apiKeyRef: await issueKey(),
        name: "MiniMax CN",
        baseUrl: "https://api.minimaxi.com/v1",
        summary: "接入 MiniMax，积分价由管理员确认",
        modelMapping: { "minimax-m4": "MiniMax-M4" },
        modelConfigs: {
          "minimax-m4": {
            contextLength: 1_000_000,
            maxOutputTokens: 131_072,
            inputCost: 533,
            outputCost: 2067,
            cachedInputCost: 33,
            reasoningLevels: ["low", "medium", "high"],
            reasoningEffortSupported: true,
            thinkingSwitchSupported: false,
          },
        },
      }),
      ctx(),
    );
    expect(result.ok, result.content).toBe(true);
    const actionId = (result.content.match(/"actionId":\s*"([^"]+)"/) ?? [])[1];
    expect(actionId).toBeTruthy();

    const action = await getAssistantAction(admin.id, actionId!);
    const args = JSON.parse(action!.args) as {
      modelConfigs: Record<string, Record<string, unknown>>;
    };
    expect(args.modelConfigs["minimax-m4"]).toMatchObject({
      upstreamId: "MiniMax-M4",
      clientId: "minimax-m4",
      inputCost: 533,
      outputCost: 2067,
      cachedInputCost: 33,
      contextLength: 1_000_000,
      maxOutputTokens: 131_072,
      reasoningLevels: ["low", "medium", "high"],
      thinkingSwitchSupported: false,
    });
  });

  it("still refuses a zero-priced model until it is confirmed or priced", async () => {
    const result = await executeTool(
      "propose_provider_create",
      JSON.stringify({
        apiKeyRef: await issueKey(),
        name: "Free or Unknown",
        summary: "接入",
        modelMapping: { x: "x" },
      }),
      ctx(),
    );
    expect(result.ok).toBe(false);
    expect(result.content).toContain("all_zero");
    expect(await listAssistantActions(admin.id)).toHaveLength(0);
  });

  it("refuses a modelConfigs key that is not in modelMapping", async () => {
    const result = await executeTool(
      "propose_provider_create",
      JSON.stringify({
        apiKeyRef: await issueKey(),
        name: "Mismatch",
        summary: "接入",
        modelMapping: { a: "upstream-a" },
        modelConfigs: { b: { inputCost: 100, outputCost: 200 } },
      }),
      ctx(),
    );
    expect(result.ok).toBe(false);
    expect(result.content).toContain("b");
    expect(await listAssistantActions(admin.id)).toHaveLength(0);
  });
});
