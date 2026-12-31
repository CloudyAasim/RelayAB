/**
 * Regression coverage for the admin domain client cut-over.
 *
 * Every admin form now reaches its route through `adminApi` -> `apiFetch`.
 * This suite pins the wire contract for the domains that used to carry their
 * own fetch calls, the success-envelope-with-a-negative-probe rule, and the
 * write-only credential handling that must survive a client refactor.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { adminApi } from "@/features/admin/api";
import { ApiClientError } from "@/lib/client/api";
import { runProbe } from "@/features/admin/providers/plans/probe-client";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(?:ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const ADMIN_SOURCES = [
  ...sourceFiles(join(ROOT, "src", "app", "(admin)", "admin")),
  ...sourceFiles(join(ROOT, "src", "features", "admin")),
  ...sourceFiles(join(ROOT, "src", "components", "admin")),
];

const call = (url: string, init: RequestInit) => ({ url, init });

function stubJson(
  payload: unknown,
  status = 200,
): Array<{ url: string; init: RequestInit }> {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push(call(url, init));
      return new Response(JSON.stringify(payload), { status });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("admin client cut-over", () => {
  it("leaves no hand-written fetch in admin client modules", () => {
    for (const file of ADMIN_SOURCES) {
      expect(readFileSync(file, "utf-8"), `${file} still calls fetch()`).not.toMatch(/\bfetch\s*\(/);
    }
  });

  it("keeps field errors visible on every migrated editor and action", () => {
    const files = [
      ["src", "features", "admin", "users", "CreateUserButton.tsx"],
      ["src", "features", "admin", "users", "UserConfig.tsx"],
      ["src", "app", "(admin)", "admin", "announcements", "AnnouncementForm.tsx"],
      ["src", "app", "(admin)", "admin", "announcements", "AnnouncementActions.tsx"],
      ["src", "app", "(admin)", "admin", "settings", "SettingsForm.tsx"],
      ["src", "components", "admin", "useSettingsSave.ts"],
      ["src", "app", "(admin)", "admin", "model-notes", "ModelConfigForm.tsx"],
      ["src", "app", "(admin)", "admin", "providers", "CreateProviderButton.tsx"],
      ["src", "app", "(admin)", "admin", "providers", "ProviderActions.tsx"],
      ["src", "features", "admin", "providers", "search", "SearchProviderForm.tsx"],
      ["src", "features", "admin", "providers", "search", "SearchProviderActions.tsx"],
      ["src", "features", "admin", "providers", "plans", "PlanForm.tsx"],
      ["src", "features", "admin", "providers", "plans", "PlanActions.tsx"],
      ["src", "features", "admin", "providers", "other", "OtherProviderForm.tsx"],
      ["src", "features", "admin", "providers", "other", "OtherProviderActions.tsx"],
    ] as const;
    // Editors carry fieldErrors directly; row actions delegate to the shared
    // mutation hook, which keeps the field sentences in the in-place error.
    for (const file of files) {
      const src = read(...file);
      expect(
        src.includes("fieldErrors") || src.includes("useAdminMutation"),
        `${file.join("/")} drops fieldErrors`,
      ).toBe(true);
    }
    const hook = read("src", "components", "admin", "useAdminMutation.ts");
    expect(hook).toContain("err.fieldErrors");
    expect(hook).toContain("apiErrorMessage(t, err.code, err.message)");
  });

  it("keeps provider credentials write-only in every editor", () => {
    const search = read("src", "features", "admin", "providers", "search", "SearchProviderForm.tsx");
    const plans = read("src", "features", "admin", "providers", "plans", "PlanForm.tsx");
    const media = read("src", "features", "admin", "providers", "media", "MediaProviderForm.tsx");
    const providers = read("src", "app", "(admin)", "admin", "providers", "ProviderActions.tsx");

    expect(search).toContain("if (apiKey.trim() || !editing) payload.apiKey = apiKey.trim();");
    expect(plans).toContain("if (apiKey || !editing) payload.apiKey = apiKey;");
    expect(media).toContain("if (apiKey || !editing) payload.apiKey = apiKey;");
    expect(providers).toContain("apiKey: values.apiKey || undefined");

    for (const source of [search, plans, media, providers]) {
      expect(source).not.toMatch(/provider\??\.apiKey/);
      expect(source).not.toMatch(/data\.provider\??\.apiKey/);
    }
  });
});

describe("adminApi wire contracts", () => {
  it("routes user, announcement, settings and model-config writes", async () => {
    const userCalls = stubJson({ ok: true, data: { user: { id: "u1" }, generatedPassword: "once" } });
    await expect(adminApi.users.create({ username: "bob", role: "user" })).resolves.toEqual({
      user: { id: "u1" },
      generatedPassword: "once",
    });
    expect(userCalls[0].url).toBe("/api/admin/users");
    expect(userCalls[0].init.method).toBe("POST");

    vi.unstubAllGlobals();
    const announcementCalls = stubJson({ ok: true, data: { announcement: { id: "a1" } } });
    await adminApi.announcements.update("a1", { enabled: false });
    expect(announcementCalls[0].url).toBe("/api/admin/announcements/a1");
    expect(announcementCalls[0].init.method).toBe("PATCH");

    vi.unstubAllGlobals();
    const settingsCalls = stubJson({ ok: true, data: { settings: {} } });
    await adminApi.settings.update({ siteName: "RelayAB" });
    expect(settingsCalls[0].url).toBe("/api/admin/settings");
    expect(settingsCalls[0].init.method).toBe("PUT");

    vi.unstubAllGlobals();
    const modelCalls = stubJson({ ok: true, data: { models: 1, notes: 0 } });
    await adminApi.modelConfig.update({ models: [] });
    expect(modelCalls[0].url).toBe("/api/admin/model-config");
    expect(modelCalls[0].init.method).toBe("POST");
  });

  it("keeps a negative provider probe inside a successful envelope as data", async () => {
    const calls = stubJson({
      ok: true,
      data: {
        reachable: false,
        status: 502,
        latencyMs: 17,
        models: [],
        detail: "HTTP 502",
      },
    });

    await expect(
      adminApi.providers.probe({ baseUrl: "https://vendor.example", apiKey: "sk-test" }),
    ).resolves.toMatchObject({ reachable: false, status: 502, detail: "HTTP 502" });
    expect(calls[0].url).toBe("/api/admin/providers/probe");
  });

  it("routes the stored-provider probe and the billed search test through the client", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("search-providers")) {
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                providerId: "s1",
                provider: "Relay",
                backend: "searxng",
                query: "q",
                results: [],
                latencyMs: 8,
                credits: 1,
                remaining: 9,
                billed: true,
              },
            }),
          );
        }
        return new Response(
          JSON.stringify({
            ok: true,
            data: { method: "GET /models", reachable: false, httpStatus: 401, latencyMs: 12, detail: "bad key" },
          }),
        );
      }),
    );

    await expect(adminApi.providers.test("p1")).resolves.toMatchObject({
      reachable: false,
      httpStatus: 401,
    });
    await expect(adminApi.searchProviders.test("s1", { query: "q", limit: 5 })).resolves.toMatchObject({
      backend: "searxng",
      credits: 1,
    });
  });

  it("keeps plan probe verdicts and request errors distinct", async () => {
    stubJson({
      ok: true,
      data: {
        ok: false,
        status: 502,
        latencyMs: 41,
        path: "/v1/token_plan/remains",
        body: { error: "quota unavailable" },
      },
    });
    await expect(runProbe({ id: "plan-1" })).resolves.toEqual({
      kind: "result",
      result: {
        ok: false,
        status: 502,
        latencyMs: 41,
        path: "/v1/token_plan/remains",
        body: { error: "quota unavailable" },
      },
    });

    vi.unstubAllGlobals();
    stubJson(
      { ok: false, error: { code: "missing_baseUrl", message: "baseUrl is required" } },
      400,
    );
    await expect(runProbe({})).resolves.toEqual({
      kind: "failure",
      failure: {
        messageKey: "admin.plans.probe.error.missingBaseUrl",
        detail: "baseUrl is required",
      },
    });
  });

  it("still surfaces a coded validation failure as ApiClientError", async () => {
    stubJson(
      {
        ok: false,
        error: {
          code: "validation_failed",
          message: "Bad input",
          fieldErrors: { name: ["Required"] },
        },
      },
      400,
    );
    const err = await adminApi.providers
      .create({ name: "" })
      .catch((caught: unknown) => caught);
    expect(err).toBeInstanceOf(ApiClientError);
    expect((err as ApiClientError).fieldErrors).toEqual({ name: ["Required"] });
  });
});