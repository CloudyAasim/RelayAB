/**
 * Regression coverage for the /api/auth, /api/me and /api/probes route family.
 *
 * These routes now share `defineRoute` authentication, contracts and the
 * envelope. The tests pin the behaviours that must survive the migration:
 * login throttling, generated-password boundaries, user isolation, optional
 * plan-key bodies, field errors and probe validation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let currentStore: import("@/lib/auth/session").InMemoryCookieStore | null = null;
vi.mock("next/headers", () => ({
  cookies: async () => currentStore,
}));

import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import { createApiKey } from "@/lib/db/keys";
import { createPlan } from "@/lib/db/plans";
import { InMemoryCookieStore, getSessionFromStore } from "@/lib/auth/session";
import {
  LOGIN_THROTTLE_WINDOW_SECONDS,
  recordLoginFailure,
} from "@/lib/auth/login-throttle";

const ROOT = process.cwd();

function readSource(...parts: string[]): string {
  return readFileSync(join(ROOT, "src", "app", "api", ...parts), "utf-8");
}

function jsonRequest(path: string, method: string, body?: unknown): Request {
  return new Request(`http://localhost${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
}

async function signIn(
  user: { id: string; username: string },
  role: "admin" | "user" = "user",
): Promise<InMemoryCookieStore> {
  const store = new InMemoryCookieStore();
  const session = await getSessionFromStore(store);
  session.userId = user.id;
  session.username = user.username;
  session.role = role;
  await session.save();
  currentStore = store;
  return store;
}

beforeEach(() => {
  __resetDbForTest();
  currentStore = null;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("route-family migration", () => {
  const routes = [
    ["auth", "login", "route.ts"],
    ["auth", "logout", "route.ts"],
    ["auth", "me", "route.ts"],
    ["auth", "password", "route.ts"],
    ["me", "keys", "route.ts"],
    ["me", "keys", "[id]", "route.ts"],
    ["me", "plans", "[plan]", "keys", "route.ts"],
    ["me", "profile", "route.ts"],
    ["me", "search-test", "route.ts"],
    ["me", "usage", "route.ts"],
    ["probes", "chat", "route.ts"],
    ["probes", "media", "route.ts"],
    ["probes", "raw", "route.ts"],
    ["probes", "search", "route.ts"],
    ["probes", "upstream", "route.ts"],
  ] as const;

  it("uses defineRoute and shared contracts instead of hand-built envelopes", () => {
    for (const route of routes) {
      const source = readSource(...route);
      expect(source, route.join("/")).toContain("defineRoute({");
      expect(source, route.join("/")).not.toContain("NextResponse.json");
    }

    expect(readSource("auth", "login", "route.ts")).toContain("LoginInputSchema");
    expect(readSource("auth", "password", "route.ts")).toContain("ChangePasswordInputSchema");
    expect(readSource("me", "profile", "route.ts")).toContain("ProfileUpdateSchema");
    expect(readSource("me", "search-test", "route.ts")).toContain("SearchTestInputSchema");
    expect(readSource("me", "keys", "route.ts")).toContain("UserApiKeyCreateSchema");
    expect(readSource("me", "keys", "[id]", "route.ts")).toContain("UserApiKeyUpdateSchema");
    expect(readSource("me", "plans", "[plan]", "keys", "route.ts")).toContain("PlanKeyCreateSchema");
    expect(readSource("probes", "chat", "route.ts")).toContain("ChatProbeInputSchema");
    expect(readSource("probes", "media", "route.ts")).toContain("MediaProbeInputSchema");
    expect(readSource("probes", "search", "route.ts")).toContain("SearchProbeInputSchema");
    expect(readSource("probes", "raw", "route.ts")).toContain("RawProbeInputSchema");
    expect(readSource("probes", "upstream", "route.ts")).toContain("ProbeTargetSchema");
  });
});

describe("auth route behaviour", () => {
  it("keeps login throttling and Retry-After on the shared envelope", async () => {
    currentStore = new InMemoryCookieStore();
    const headers = { "x-forwarded-for": "203.0.113.10" };
    for (let i = 0; i < 8; i++) {
      await recordLoginFailure(new Headers(headers), "throttled-user");
    }

    const { POST } = await import("@/app/api/auth/login/route");
    const res = await POST(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({ username: "throttled-user", password: "wrong" }),
      }),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe(String(LOGIN_THROTTLE_WINDOW_SECONDS));
    expect(await res.json()).toEqual({
      ok: false,
      error: {
        code: "rate_limited",
        message: "Too many failed sign-in attempts. Please try again later.",
      },
    });
  });

  it("returns the standard unauthenticated envelope and public user shape", async () => {
    currentStore = new InMemoryCookieStore();
    const { GET } = await import("@/app/api/auth/me/route");
    const unauth = await GET(new Request("http://localhost/api/auth/me"));
    expect(unauth.status).toBe(401);
    expect(await unauth.json()).toEqual({
      ok: false,
      error: { code: "unauthenticated", message: "Login required" },
    });

    const user = (await createUser({ username: "me-user", password: "longenoughpw" }))!;
    await signIn(user);
    const authed = await GET(new Request("http://localhost/api/auth/me"));
    expect(authed.status).toBe(200);
    const body = (await authed.json()) as { data: { user: Record<string, unknown> } };
    expect(body.data.user.username).toBe("me-user");
    expect(body.data.user.passwordHash).toBeUndefined();
  });

  it("keeps password validation as bad_request while returning fieldErrors", async () => {
    const user = (await createUser({ username: "pw-user", password: "longenoughpw" }))!;
    await signIn(user);
    const { POST } = await import("@/app/api/auth/password/route");
    const res = await POST(
      jsonRequest("/api/auth/password", "POST", {
        currentPassword: "longenoughpw",
        newPassword: "short",
        confirmPassword: "short",
      }),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      ok: boolean;
      error: { code: string; fieldErrors?: Record<string, string[]> };
    };
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("bad_request");
    expect(body.error.fieldErrors?.newPassword?.[0]).toContain("8 characters");
  });
});

describe("self-service key boundaries", () => {
  it("never returns plaintext or secret metadata from the key list", async () => {
    const user = (await createUser({ username: "list-user", password: "longenoughpw" }))!;
    await createApiKey({ userId: user.id, label: "existing" });
    await signIn(user);

    const { GET } = await import("@/app/api/me/keys/route");
    const res = await GET(new Request("http://localhost/api/me/keys"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { keys: Array<Record<string, unknown>> };
    };
    expect(body.data.keys).toHaveLength(1);
    expect(body.data.keys[0].plainKey).toBeUndefined();
    expect(body.data.keys[0].hash).toBeUndefined();
    expect(body.data.keys[0].prefix).toBeUndefined();
  });

  it("accepts an empty plan-key create body and returns plaintext only on create", async () => {
    const plan = await createPlan({
      name: "Contract plan",
      kind: "minimax",
      baseUrl: "https://plan.example",
      apiKey: "sk-plan",
    });
    const user = (await createUser({
      username: "plan-user",
      password: "longenoughpw",
      allowedPlans: [plan.id],
    }))!;
    await signIn(user);

    const { GET, POST } = await import("@/app/api/me/plans/[plan]/keys/route");
    const created = await POST(
      new Request(`http://localhost/api/me/plans/${plan.id}/keys`, {
        method: "POST",
      }),
      { params: Promise.resolve({ plan: plan.id }) },
    );
    expect(created.status).toBe(200);
    const createdBody = (await created.json()) as {
      data: { plainKey: string; planId: string };
    };
    expect(createdBody.data.plainKey).toMatch(/^sk-relay-/);
    expect(createdBody.data.planId).toBe(plan.id);

    const listed = await GET(
      new Request(`http://localhost/api/me/plans/${plan.id}/keys`),
      { params: Promise.resolve({ plan: plan.id }) },
    );
    expect(listed.status).toBe(200);
    const listedBody = (await listed.json()) as {
      data: { keys: Array<Record<string, unknown>> };
    };
    expect(listedBody.data.keys).toHaveLength(1);
    expect(listedBody.data.keys[0].plainKey).toBeUndefined();
  });

  it("returns fieldErrors for probe request contracts", async () => {
    const user = (await createUser({ username: "probe-user", password: "longenoughpw" }))!;
    await signIn(user);
    const { POST } = await import("@/app/api/probes/chat/route");
    const res = await POST(
      jsonRequest("/api/probes/chat", "POST", {
        baseUrl: "https://probe.example/v1",
        apiKey: "sk-test",
        model: "",
      }),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      ok: boolean;
      error: { code: string; fieldErrors?: Record<string, string[]> };
    };
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe("bad_request");
    expect(body.error.fieldErrors?.model?.[0]).toBe("请填写模型名");
  });
});