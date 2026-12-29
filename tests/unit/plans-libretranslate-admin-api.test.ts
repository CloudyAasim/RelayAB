/**
 * Admin API for a LibreTranslate "other provider": create and patch through the
 * same `/api/admin/plans` routes the panel uses, with the upstream key never
 * returned to the client.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

let currentStore: import("@/lib/auth/session").InMemoryCookieStore | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => currentStore,
}));

import { POST, GET } from "@/app/api/admin/plans/route";
import { PATCH } from "@/app/api/admin/plans/[id]/route";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import { getPlanById } from "@/lib/db/plans";
import { decryptSecret } from "@/lib/crypto/secrets";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";

async function signInAdmin(): Promise<void> {
  const store = new InMemoryCookieStore();
  currentStore = store;
  const admin = await createUser({
    username: "lt-plan-admin",
    password: "correct horse battery",
    displayName: "lt-plan-admin",
    role: "admin",
  });
  const session = await getSessionFromStore(store);
  session.userId = admin!.id;
  session.username = admin!.username;
  session.role = admin!.role;
  await session.save();
}

function postReq(body: unknown): Request {
  return new Request("https://relay.test/api/admin/plans", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function patchReq(id: string, body: unknown): Request {
  return new Request(`https://relay.test/api/admin/plans/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("LibreTranslate other provider via the admin API", () => {
  beforeEach(() => {
    __resetDbForTest();
    currentStore = null;
  });

  it("creates it with an optional key and never returns the key", async () => {
    await signInAdmin();
    const res = await POST(
      postReq({
        name: "LibreTranslate",
        kind: "local",
        localType: "libretranslate",
        baseUrl: "https://lt.example.com/",
        apiKey: "lt-secret",
      }),
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain("lt-secret");
    expect(text).not.toContain("encryptedApiKey");
    const json = JSON.parse(text) as { data: { plan: Record<string, unknown> } };
    const plan = json.data.plan;
    expect(plan).toMatchObject({
      name: "LibreTranslate",
      kind: "local",
      localType: "libretranslate",
      baseUrl: "https://lt.example.com",
      localModel: "",
      pool: [],
      hasApiKey: true,
    });
    expect(plan).not.toHaveProperty("encryptedApiKey");
    const stored = await getPlanById(String(plan.id));
    expect(decryptSecret(stored!.encryptedApiKey)).toBe("lt-secret");

    const list = await GET();
    const listText = await list.text();
    expect(listText).not.toContain("lt-secret");
    expect(listText).toContain("libretranslate");
  });

  it("patches address and keeps the stored key when apiKey is omitted", async () => {
    await signInAdmin();
    const created = await POST(
      postReq({
        name: "LT",
        kind: "local",
        localType: "libretranslate",
        baseUrl: "https://lt.example.com",
        apiKey: "first-secret",
      }),
    );
    const id = ((await created.json()) as { data: { plan: { id: string } } }).data.plan.id;

    const patched = await PATCH(
      patchReq(id, { baseUrl: "https://lt2.example.com", name: "LT2" }),
      { params: Promise.resolve({ id }) },
    );
    expect(patched.status).toBe(200);
    const stored = await getPlanById(id);
    expect(stored!.name).toBe("LT2");
    expect(stored!.baseUrl).toBe("https://lt2.example.com");
    expect(decryptSecret(stored!.encryptedApiKey)).toBe("first-secret");
  });

  it("refuses a LibreTranslate service without an upstream address", async () => {
    await signInAdmin();
    const res = await POST(
      postReq({ name: "LT", kind: "local", localType: "libretranslate" }),
    );
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: { message: string } };
    expect(json.error.message).toContain("baseUrl is required");
  });
});
