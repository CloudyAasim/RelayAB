/**
 * The assistant can see and propose changes to "其它服务商" (local plans such as
 * the high-concurrency translation service), and can configure thinking
 * level/switch and other forced parameters per upstream model.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

let currentStore: import("@/lib/auth/session").InMemoryCookieStore | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => currentStore,
}));

import { POST } from "@/app/api/assistant/actions/[id]/route";
import { executeTool, toolDefinitions } from "@/lib/assistant/tools";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import { createProvider } from "@/lib/db/providers";
import { createPlan, getPlanById } from "@/lib/db/plans";
import { getAssistantAction } from "@/lib/db/assistant";
import type { User } from "@/lib/db/types";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";
import { checkProposal } from "@/lib/assistant/proposal-validation";
import { renderLocalPlanDiff } from "@/lib/assistant/diff";

function decide(id: string, body: unknown): Promise<Response> {
  return POST(
    new Request(`https://api.example/api/assistant/actions/${id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe("assistant: other providers", () => {
  let admin: User;
  let store: InMemoryCookieStore;

  beforeEach(async () => {
    __resetDbForTest();
    store = new InMemoryCookieStore();
    currentStore = store;
    admin = (await createUser({
      username: "other-admin",
      password: "correct horse battery",
      displayName: "other-admin",
      role: "admin",
    }))!;
    const session = await getSessionFromStore(store);
    session.userId = admin.id;
    session.username = admin.username;
    session.role = admin.role;
    await session.save();
  });

  afterEach(() => {
    currentStore = null;
    vi.unstubAllGlobals();
  });

  const ctx = () => ({ user: { ...admin, timezone: "shanghai" as const } });

  async function seedOtherProvider() {
    const provider = await createProvider({
      name: "AMD 开发者",
      kind: "openai",
      baseUrl: "https://developer.amd.com.cn/radeon/api/v1",
      apiKey: "sk-amd",
      modelMapping: { "AMD/Hy4-flash": "AMD/Hy4-flash" },
    });
    const plan = await createPlan({
      name: "Translate-Free",
      kind: "local",
      localType: "translation",
      localModel: "translate-free",
      pool: [
        {
          providerId: provider.id,
          model: "AMD/Hy4-flash",
          weight: 2,
          parameters: { temperature: 0.2 },
        },
      ],
    });
    return { provider, plan };
  }

  it("exposes admin-only list and propose tools", () => {
    const userTools = toolDefinitions(false).map((t) => t.function.name);
    const adminTools = toolDefinitions(true).map((t) => t.function.name);
    expect(adminTools).toContain("list_other_providers");
    expect(adminTools).toContain("propose_other_provider_update");
    expect(userTools).not.toContain("list_other_providers");
    expect(userTools).not.toContain("propose_other_provider_update");
  });

  it("lists local plans with pool entries and their per-model parameters", async () => {
    const { plan } = await seedOtherProvider();
    const result = await executeTool("list_other_providers", "{}", ctx() as never);
    expect(result.ok).toBe(true);
    const data = JSON.parse(result.content) as Array<Record<string, unknown>>;
    expect(data).toHaveLength(1);
    const item = data[0];
    expect(item).toMatchObject({
      id: plan.id,
      name: "Translate-Free",
      localModel: "translate-free",
      localType: "translation",
      enabled: true,
    });
    const pool = item.pool as Array<Record<string, unknown>>;
    expect(pool).toHaveLength(1);
    expect(pool[0]).toMatchObject({
      id: plan.pool![0].id,
      providerName: "AMD 开发者",
      model: "AMD/Hy4-flash",
      weight: 2,
      parameters: { temperature: 0.2 },
    });
  });

  it("proposes per-model parameters and applies them after approval", async () => {
    const { plan } = await seedOtherProvider();
    const entryId = plan.pool![0].id;

    const proposed = await executeTool(
      "propose_other_provider_update",
      JSON.stringify({
        planId: plan.id,
        summary: "把翻译模型的思考等级调到最低并关闭思考",
        modelParameters: [
          {
            entryId,
            parameters: {
              temperature: 0.2,
              reasoning_effort: "none",
              thinking: { type: "disabled" },
            },
          },
        ],
      }),
      ctx() as never,
    );
    expect(proposed.ok).toBe(true);
    const actionId = (proposed.content.match(/"actionId":\s*"([^"]+)"/) ?? [])[1];
    expect(actionId).toBeTruthy();

    const action = await getAssistantAction(admin.id, actionId);
    expect(action?.kind).toBe("local_plan.update");
    expect(action?.diff).toContain("reasoning_effort");
    expect(action?.diff).toContain('thinking: {"type":"disabled"}');
    // Unchanged existing fields are kept, not shown as a change.
    expect(action?.diff).not.toContain("temperature");

    // Proposal only: the row is untouched until approval.
    expect((await getPlanById(plan.id))!.pool![0].parameters).toEqual({ temperature: 0.2 });

    const res = await decide(actionId, { decision: "approve" });
    expect(res.status).toBe(200);
    const after = await getPlanById(plan.id);
    expect(after!.pool![0].parameters).toEqual({
      temperature: 0.2,
      reasoning_effort: "none",
      thinking: { type: "disabled" },
    });
    // Other fields untouched.
    expect(after!.pool![0].weight).toBe(2);
    expect(after!.localModel).toBe("translate-free");
  });

  it("refuses unknown pool entries and malformed parameters at proposal time", async () => {
    const { plan } = await seedOtherProvider();
    const unknown = await executeTool(
      "propose_other_provider_update",
      JSON.stringify({
        planId: plan.id,
        summary: "x",
        modelParameters: [{ entryId: "no-such-entry", parameters: {} }],
      }),
      ctx() as never,
    );
    expect(unknown.ok).toBe(false);
    expect(unknown.content).toContain("no-such-entry");

    const bad = await executeTool(
      "propose_other_provider_update",
      JSON.stringify({
        planId: plan.id,
        summary: "x",
        modelParameters: [{ entryId: plan.pool![0].id, parameters: { model: "hijack" } }],
      }),
      ctx() as never,
    );
    expect(bad.ok).toBe(false);
    expect(bad.content).toContain("model");

    const gate = checkProposal("local_plan.update", {
      modelParameters: [{ entryId: plan.pool![0].id, parameters: { max_tokens: 0 } }],
    });
    expect(gate.ok).toBe(false);
  });

  it("renders a per-model before/after diff", async () => {
    const { plan, provider } = await seedOtherProvider();
    const diff = renderLocalPlanDiff(
      plan,
      {
        modelParameters: [
          {
            entryId: plan.pool![0].id,
            parameters: { temperature: 0.1, reasoning_effort: "low" },
          },
        ],
      },
      "配置思考等级",
      new Map([[provider.id, provider.name]]),
    );
    expect(diff).toContain("AMD 开发者 · AMD/Hy4-flash");
    expect(diff).toContain("+ reasoning_effort: low");
    expect(diff).toContain("~ temperature: 0.2 → 0.1");
  });
});
