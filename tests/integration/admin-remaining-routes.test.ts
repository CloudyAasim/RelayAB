/**
 * Targeted HTTP coverage for the remaining admin routes after the shared
 * defineRoute/ok/fail migration: providers, media, plans, model-config,
 * settings and usage.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

let currentStore: import("@/lib/auth/session").InMemoryCookieStore | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => currentStore,
}));

import { __resetDbForTest } from "@/lib/db/sqlite";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";
import { createUser } from "@/lib/db/users";
import { createProvider, getProviderById } from "@/lib/db/providers";
import { getPlanById } from "@/lib/db/plans";
import { getSettings } from "@/lib/db/settings";

async function loginAdmin(): Promise<void> {
  const admin = await createUser({
    username: "admin",
    password: "pw",
    role: "admin",
  });
  const store = new InMemoryCookieStore();
  const session = await getSessionFromStore(store);
  session.userId = admin.id;
  session.username = admin.username;
  session.role = admin.role;
  await session.save();
  currentStore = store;
}

const jsonRequest = (path: string, method: string, body: unknown): Request =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const paramsFor = (id: string) => ({ params: Promise.resolve({ id }) });

async function expectForbidden(res: Response): Promise<void> {
  expect(res.status).toBe(403);
  expect(await res.json()).toEqual({
    ok: false,
    error: { code: "forbidden", message: "Admin required" },
  });
}

beforeEach(() => {
  __resetDbForTest();
  currentStore = null;
});

describe("remaining admin API contracts", () => {
  it("preserves the legacy anonymous 403 on every remaining admin surface", async () => {
    currentStore = new InMemoryCookieStore();

    const { GET: providersGET } = await import("@/app/api/admin/providers/route");
    const { GET: mediaGET } = await import("@/app/api/admin/media-providers/route");
    const { GET: plansGET } = await import("@/app/api/admin/plans/route");
    const { GET: settingsGET } = await import("@/app/api/admin/settings/route");
    const { GET: usageGET } = await import("@/app/api/admin/usage/route");
    const { GET: usersGET } = await import("@/app/api/admin/users/route");
    const { GET: keysGET } = await import("@/app/api/admin/keys/route");
    const { GET: groupsGET } = await import("@/app/api/admin/groups/route");
    const { POST: providerProbe } = await import("@/app/api/admin/providers/probe/route");
    const { POST: planProbe } = await import("@/app/api/admin/plans/probe/route");
    const { POST: modelConfig } = await import("@/app/api/admin/model-config/route");

    await expectForbidden(await providersGET(new Request("http://localhost/api/admin/providers")));
    await expectForbidden(await mediaGET(new Request("http://localhost/api/admin/media-providers")));
    await expectForbidden(await plansGET(new Request("http://localhost/api/admin/plans")));
    await expectForbidden(await settingsGET(new Request("http://localhost/api/admin/settings")));
    await expectForbidden(await usageGET(new Request("http://localhost/api/admin/usage")));
    await expectForbidden(await usersGET(new Request("http://localhost/api/admin/users")));
    await expectForbidden(await keysGET(new Request("http://localhost/api/admin/keys")));
    await expectForbidden(await groupsGET(new Request("http://localhost/api/admin/groups")));
    await expectForbidden(await providerProbe(jsonRequest("/api/admin/providers/probe", "POST", {})));
    await expectForbidden(await planProbe(jsonRequest("/api/admin/plans/probe", "POST", {})));
    await expectForbidden(await modelConfig(jsonRequest("/api/admin/model-config", "POST", {})));
  });

  it("migrates provider CRUD and probe validation to the shared envelope", async () => {
    await loginAdmin();
    const { GET, POST } = await import("@/app/api/admin/providers/route");
    const { DELETE, GET: getOne, PATCH } = await import("@/app/api/admin/providers/[id]/route");
    const { POST: probe } = await import("@/app/api/admin/providers/probe/route");

    const createdRes = await POST(
      jsonRequest("/api/admin/providers", "POST", {
        name: "Provider",
        kind: "openai",
        baseUrl: "https://upstream.example/v1",
        apiKey: "sk-provider-secret",
        enabled: true,
        priority: 2,
      }),
    );
    expect(createdRes.status).toBe(200);
    const createdText = await createdRes.clone().text();
    expect(createdText).not.toContain("sk-provider-secret");
    expect(createdText).not.toContain("encryptedApiKey");
    const provider = JSON.parse(createdText).data.provider;

    const listRes = await GET(new Request("http://localhost/api/admin/providers"));
    expect(listRes.status).toBe(200);
    expect(await listRes.text()).not.toContain("encryptedApiKey");
    expect((await getOne(new Request(`http://localhost/api/admin/providers/${provider.id}`), paramsFor(provider.id))).status).toBe(200);

    const patched = await PATCH(
      jsonRequest(`/api/admin/providers/${provider.id}`, "PATCH", { name: "Provider 2", enabled: false }),
      paramsFor(provider.id),
    );
    expect(patched.status).toBe(200);
    expect((await patched.json()).data.provider.name).toBe("Provider 2");
    expect((await getProviderById(provider.id))?.enabled).toBe(false);

    const missingUrl = await probe(jsonRequest("/api/admin/providers/probe", "POST", {}));
    expect(missingUrl.status).toBe(400);
    expect(await missingUrl.json()).toEqual({
      ok: false,
      error: { code: "missing_baseUrl", message: "baseUrl is required" },
    });
    const missingKey = await probe(
      jsonRequest("/api/admin/providers/probe", "POST", { baseUrl: "https://upstream.example" }),
    );
    expect(missingKey.status).toBe(400);
    expect(await missingKey.json()).toEqual({
      ok: false,
      error: { code: "missing_apiKey", message: "apiKey is required" },
    });
    const badJson = await probe(
      new Request("http://localhost/api/admin/providers/probe", { method: "POST", body: "{" }),
    );
    expect(badJson.status).toBe(400);
    expect((await badJson.json()).error.code).toBe("bad_json");

    const deleted = await DELETE(
      new Request(`http://localhost/api/admin/providers/${provider.id}`, { method: "DELETE" }),
      paramsFor(provider.id),
    );
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ ok: true, data: { deletedProviderId: provider.id } });
  });

  it("migrates media-provider CRUD while keeping validation and DTO warnings shape", async () => {
    await loginAdmin();
    const { GET, POST } = await import("@/app/api/admin/media-providers/route");
    const { DELETE, GET: getOne, PATCH } = await import("@/app/api/admin/media-providers/[id]/route");

    const invalid = await POST(
      jsonRequest("/api/admin/media-providers", "POST", { name: "OnlyName" }),
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({
      ok: false,
      error: { code: "bad_request", message: "name, baseUrl and apiKey are required" },
    });

    const createdRes = await POST(
      jsonRequest("/api/admin/media-providers", "POST", {
        name: "Media",
        baseUrl: "https://media.example",
        apiKey: "media-secret",
        mode: "passthrough",
        passthroughPaths: ["/v1"],
      }),
    );
    expect(createdRes.status).toBe(200);
    const createdText = await createdRes.clone().text();
    expect(createdText).not.toContain("media-secret");
    expect(createdText).not.toContain("encryptedApiKey");
    const provider = JSON.parse(createdText).data.provider;
    expect(provider.mode).toBe("passthrough");
    expect((await GET(new Request("http://localhost/api/admin/media-providers"))).status).toBe(200);
    expect((await getOne(new Request(`http://localhost/api/admin/media-providers/${provider.id}`), paramsFor(provider.id))).status).toBe(200);

    const patched = await PATCH(
      jsonRequest(`/api/admin/media-providers/${provider.id}`, "PATCH", { name: "Media 2", enabled: false }),
      paramsFor(provider.id),
    );
    expect(patched.status).toBe(200);
    expect((await patched.json()).data.provider.name).toBe("Media 2");

    const deleted = await DELETE(
      new Request(`http://localhost/api/admin/media-providers/${provider.id}`, { method: "DELETE" }),
      paramsFor(provider.id),
    );
    expect(deleted.status).toBe(200);
  });

  it("migrates plan CRUD and probe validation without exposing credentials", async () => {
    await loginAdmin();
    const { GET, POST } = await import("@/app/api/admin/plans/route");
    const { DELETE, GET: getOne, PATCH } = await import("@/app/api/admin/plans/[id]/route");
    const { POST: probe } = await import("@/app/api/admin/plans/probe/route");

    const createdRes = await POST(
      jsonRequest("/api/admin/plans", "POST", {
        name: "Plan",
        kind: "minimax",
        baseUrl: "https://plan.example",
        apiKey: "plan-secret",
      }),
    );
    expect(createdRes.status).toBe(200);
    const createdText = await createdRes.clone().text();
    expect(createdText).not.toContain("plan-secret");
    expect(createdText).not.toContain("encryptedApiKey");
    const plan = JSON.parse(createdText).data.plan;
    expect((await GET(new Request("http://localhost/api/admin/plans"))).status).toBe(200);
    expect((await getOne(new Request(`http://localhost/api/admin/plans/${plan.id}`), paramsFor(plan.id))).status).toBe(200);
    expect((await getPlanById(plan.id))?.encryptedApiKey).not.toContain("plan-secret");

    const patched = await PATCH(
      jsonRequest(`/api/admin/plans/${plan.id}`, "PATCH", { name: "Plan 2" }),
      paramsFor(plan.id),
    );
    expect(patched.status).toBe(200);
    expect((await patched.json()).data.plan.name).toBe("Plan 2");

    const missingUrl = await probe(jsonRequest("/api/admin/plans/probe", "POST", {}));
    expect(missingUrl.status).toBe(400);
    expect((await missingUrl.json()).error.code).toBe("missing_baseUrl");
    const badPath = await probe(
      jsonRequest("/api/admin/plans/probe", "POST", {
        baseUrl: "https://plan.example",
        apiKey: "k",
        probePath: "bad",
      }),
    );
    expect(badPath.status).toBe(400);
    expect((await badPath.json()).error.code).toBe("bad_probe_path");

    const deleted = await DELETE(
      new Request(`http://localhost/api/admin/plans/${plan.id}`, { method: "DELETE" }),
      paramsFor(plan.id),
    );
    expect(deleted.status).toBe(200);
  });

  it("migrates model-config, settings and usage with fieldErrors and sanitized responses", async () => {
    await loginAdmin();
    const provider = await createProvider({
      name: "Provider",
      kind: "openai",
      apiKey: "upstream-secret",
      modelMapping: {},
    });
    const { POST: modelConfig } = await import("@/app/api/admin/model-config/route");
    const { GET: settingsGET, PUT: settingsPUT } = await import("@/app/api/admin/settings/route");
    const { GET: usageGET } = await import("@/app/api/admin/usage/route");

    const modelRes = await modelConfig(
      jsonRequest("/api/admin/model-config", "POST", {
        models: [{ providerId: provider.id, clientId: "m", upstreamId: "u", cachedInputCost: null }],
        notes: { m: { note: "hello" } },
      }),
    );
    expect(modelRes.status).toBe(200);
    expect(await modelRes.json()).toEqual({ ok: true, data: { models: 1, notes: 1 } });
    expect((await getProviderById(provider.id))?.modelConfigs?.m.cachedInputCost).toBeUndefined();
    expect((await getSettings()).modelNotes?.m.note).toBe("hello");

    const invalidModel = await modelConfig(
      jsonRequest("/api/admin/model-config", "POST", { models: [], unknown: true }),
    );
    expect(invalidModel.status).toBe(400);
    const invalidModelBody = await invalidModel.json();
    expect(invalidModelBody.error.code).toBe("bad_request");
    expect(invalidModelBody.error.fieldErrors).toBeTruthy();

    const settingsRes = await settingsGET(new Request("http://localhost/api/admin/settings"));
    expect(settingsRes.status).toBe(200);
    expect((await settingsRes.json()).data).toHaveProperty("models");
    const settingsPutRes = await settingsPUT(
      jsonRequest("/api/admin/settings", "PUT", { siteName: "Relay", publicUrl: "" }),
    );
    expect(settingsPutRes.status).toBe(200);
    expect((await getSettings()).siteName).toBe("Relay");

    const usageRes = await usageGET(new Request("http://localhost/api/admin/usage"));
    expect(usageRes.status).toBe(200);
    expect((await usageRes.json()).data).toHaveProperty("summary");
  });
});
