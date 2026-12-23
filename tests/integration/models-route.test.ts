/**
 * GET /v1/models authentication surface.
 *
 * This endpoint must require a valid key. An unauthenticated model catalogue
 * leaked the whole provider mapping to anonymous visitors on one deployment,
 * so these tests pin the contract: no key → 401, wrong key → 401, valid key →
 * 200 with only that key's allowed models.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createApiKey } from "@/lib/db/keys";
import { createUser } from "@/lib/db/users";
import { createProvider } from "@/lib/db/providers";
import { GET } from "@/app/api/v1/models/route";

function request(authorization?: string): Request {
  return new Request("http://localhost:3000/v1/models", {
    headers: authorization ? { Authorization: authorization } : {},
  });
}

async function seed(): Promise<{ key: string; restrictedKey: string }> {
  await createProvider({
    name: "OpenAI",
    kind: "openai",
    baseUrl: "https://upstream.test/v1",
    apiKey: "sk-upstream",
    enabled: true,
    modelMapping: { "model-a": "upstream-a", "model-b": "upstream-b" },
  });

  const open = await createUser({
    username: "models-open-" + Math.random().toString(36).slice(2, 6),
    password: "x",
    quotaType: "credits",
    quotaLimit: 1000,
    allowedModels: null,
  });
  const openKey = await createApiKey({ userId: open.id, label: "open" });

  const narrow = await createUser({
    username: "models-narrow-" + Math.random().toString(36).slice(2, 6),
    password: "x",
    quotaType: "credits",
    quotaLimit: 1000,
    allowedModels: ["model-a"],
  });
  // The whitelist lives on the key, not the user.
  const narrowKey = await createApiKey({
    userId: narrow.id,
    label: "narrow",
    allowedModels: ["model-a"],
  });

  return { key: openKey.plainKey, restrictedKey: narrowKey.plainKey };
}

describe("GET /v1/models", () => {
  beforeEach(() => {
    __resetDbForTest();
  });

  it("rejects a request with no Authorization header", async () => {
    await seed();
    const res = await GET(request());
    expect(res.status).toBe(401);
    // OpenAI's envelope, not the old `{ok:false,error:{code,message}}` one.
    const body = (await res.json()) as { error: { code: string; type: string } };
    expect(body.error.code).toBeTruthy();
    expect(body.error.type).toBe("authentication_error");
  });

  it("rejects an unknown key", async () => {
    await seed();
    const res = await GET(request("Bearer sk-relay-0000000000000000000000000000000000000000000"));
    expect(res.status).toBe(401);
  });

  it("rejects a malformed Authorization header", async () => {
    await seed();
    const res = await GET(request("Basic dXNlcjpwYXNz"));
    expect(res.status).toBe(401);
  });

  it("returns the catalogue for a valid key", async () => {
    const { key } = await seed();
    const res = await GET(request(`Bearer ${key}`));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { object: string; data: Array<{ id: string }> };
    expect(body.object).toBe("list");
    expect(body.data.map((m) => m.id).sort()).toEqual(["model-a", "model-b"]);
  });

  it("only lists models the key's owner is allowed to call", async () => {
    const { restrictedKey } = await seed();
    const res = await GET(request(`Bearer ${restrictedKey}`));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ id: string }> };
    expect(body.data.map((m) => m.id)).toEqual(["model-a"]);
  });

  it("publishes configured model limits in the extended model-list shape", async () => {
    await createProvider({
      name: "Configured",
      kind: "openai",
      baseUrl: "https://upstream.test/v1",
      apiKey: "sk-upstream",
      enabled: true,
      modelMapping: { "rich-model": "upstream-rich" },
      modelConfigs: {
        "rich-model": {
          upstreamId: "upstream-rich",
          clientId: "rich-model",
          displayName: "Rich Model",
          purpose: "chat",
          contextLength: 1048576,
          maxOutputTokens: 65536,
          reasoningLevels: ["low", "high"],
          inputCost: 1,
          outputCost: 2,
          enabled: true,
        },
      },
    });
    const { updateSettings } = await import("@/lib/db/settings");
    await updateSettings({
      modelNotes: { "rich-model": { displayName: "Rich Model", note: "Large context model." } },
    });
    const user = await createUser({
      username: "models-rich-" + Math.random().toString(36).slice(2, 6),
      password: "x",
      quotaType: "credits",
      quotaLimit: 1000,
      allowedModels: null,
    });
    const created = await createApiKey({ userId: user.id, label: "rich" });
    const res = await GET(request(`Bearer ${created.plainKey}`));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: Array<Record<string, unknown>>;
    };
    const entry = body.data.find((m) => m.id === "rich-model");
    expect(entry).toMatchObject({
      id: "rich-model",
      object: "model",
      owned_by: "relayab",
      name: "Rich Model",
      description: "Large context model.",
      context_length: 1048576,
      max_output_tokens: 65536,
      reasoning_levels: ["low", "high"],
      top_provider: {
        context_length: 1048576,
        max_completion_tokens: 65536,
      },
      relay: { kind: "chat" },
    });
  });
});
