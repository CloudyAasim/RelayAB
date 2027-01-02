/**
 * tests/unit/admin-media-provider-client.test.ts
 *
 * The media provider editor and its row actions used to hand-write their
 * `/api/admin/media-providers` requests and read `data.ok` off the response
 * themselves. Both now go through `adminApi.mediaProviders` -> `apiFetch`.
 *
 * What is pinned here:
 *  - the internal calls are made by the feature client that owns the route;
 *  - a failure arrives as an `ApiClientError`, its code is localized and its
 *    `fieldErrors` reach the fields they belong to;
 *  - the credential stays write-only: it goes out on create and on an update
 *    that carries one, and nothing reads it back into the form;
 *  - the form behaviour the routes depend on is untouched (the three modes, the
 *    spec dry-run payload, the structured model table, the shared status line).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";

const SRC = join(process.cwd(), "src");
const read = (...parts: string[]): string => readFileSync(join(SRC, ...parts), "utf-8");

const FORM = read("features", "admin", "providers", "media", "MediaProviderForm.tsx");
const ACTIONS = read("features", "admin", "providers", "media", "MediaProviderActions.tsx");
const CLIENT = read("features", "admin", "api.ts");
const MUTATION = read("components", "admin", "useAdminMutation.ts");

describe("the media provider editor calls the internal API through the feature client", () => {
  it("imports the client instead of fetching", () => {
    expect(FORM).toContain('import { adminApi } from "@/features/admin/api"');
    expect(FORM).toContain("adminApi.mediaProviders.create(");
    expect(FORM).toContain("adminApi.mediaProviders.update(");
    expect(FORM).not.toMatch(/await fetch\(/);
    expect(FORM).not.toContain("data.ok");
  });

  it("resolves the error code and keeps the field sentences", () => {
    expect(FORM).toContain("ApiClientError");
    expect(FORM).toContain("apiErrorMessage(t, err.code, err.message)");
    expect(FORM).toContain("setFieldErrors(err.fieldErrors ?? null)");
    expect(FORM).toContain('fieldError("name")');
    expect(FORM).toContain('fieldError("baseUrl")');
    expect(FORM).toContain('fieldError("apiKey")');
    expect(FORM).toContain('fieldError("priority")');
    // A network failure is not an API answer, so it says so instead of "failed".
    expect(FORM).toContain('t("common.networkError")');
  });

  it("keeps the credential write-only", () => {
    // Blank in edit mode means "keep the stored one", so the key is only sent
    // when the operator typed one (or when creating).
    expect(FORM).toContain("if (apiKey || !editing) payload.apiKey = apiKey;");
    expect(FORM).toContain('const [apiKey, setApiKey] = useState("");');
    expect(FORM).toContain('type="password"');
    // Nothing reads a stored or answered key back into the form.
    expect(FORM).not.toContain("provider?.apiKey");
    expect(FORM).not.toContain("provider.apiKey");
    expect(FORM).not.toContain("data.provider");
  });

  it("leaves the form behaviour the routes depend on alone", () => {
    expect(FORM).toContain('...(mode === "custom" ? { specs } : {})');
    expect(FORM).toContain('...(mode === "preset" ? { presetId } : {})');
    expect(FORM).toContain("models: modelsFromRows(modelRows)");
    expect(FORM).toContain("modelRowsProblem(modelRows)");
    expect(FORM).toContain("switchToCustomFromTemplate");
    expect(FORM).toContain("importModelsFromSpecs");
    expect(FORM).toContain("<MediaModelsEditor");
    expect(FORM).toContain("<FormStatus");
    expect(FORM).toContain("<FormFooter");
  });
});

describe("the media provider row actions call the same client", () => {
  it("toggles and deletes through the feature client", () => {
    expect(ACTIONS).toContain('import { adminApi } from "@/features/admin/api"');
    expect(read("features", "admin", "providers", "media", "MediaProviderDetail.tsx")).toContain('kind="media"');
    expect(ACTIONS).toContain("adminApi.mediaProviders.remove(provider.id)");
    expect(ACTIONS).not.toMatch(/await fetch\(/);
    expect(ACTIONS).not.toContain("data.ok");
  });

  it("resolves the error code and keeps the field sentences in place", () => {
    // The row delegates localization to the shared hook and renders the
    // sentence beside the controls instead of an alert().
    expect(ACTIONS).toContain("useAdminMutation");
    expect(ACTIONS).toContain("<FormStatus error={error}");
    expect(ACTIONS).not.toMatch(/\balert\(/);
    expect(MUTATION).toContain("apiErrorMessage(t, err.code, err.message)");
    expect(MUTATION).toContain("err.fieldErrors");
    expect(MUTATION).toContain('t("common.networkError")');
  });

  it("soft-refreshes after a change, keeping the reader's place", () => {
    expect(ACTIONS).toContain("useAdminMutation");
    expect(MUTATION).toContain("router.refresh()");
    expect(ACTIONS).not.toContain("window.location.reload");
  });
});

describe("adminApi.mediaProviders on the wire", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("owns the three routes", () => {
    expect(CLIENT).toContain("mediaProviders: {");
    expect(CLIENT).toContain('"/api/admin/media-providers"');
    expect(CLIENT).toContain("`/api/admin/media-providers/${id}`");
  });

  it("POSTs a new provider and returns the envelope's data", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ ok: true, data: { provider: { id: "m1" } } }), { status: 200 });
      }),
    );

    await expect(
      adminApi.mediaProviders.create({ name: "n", baseUrl: "https://x", apiKey: "sk-secret" }),
    ).resolves.toEqual({ provider: { id: "m1" } });
    expect(calls[0].url).toBe("/api/admin/media-providers");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      name: "n",
      baseUrl: "https://x",
      apiKey: "sk-secret",
    });
    expect((calls[0].init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
  });

  it("PATCHes one provider", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ ok: true, data: { provider: { id: "m1" } } }), { status: 200 });
      }),
    );

    await expect(adminApi.mediaProviders.update("m1", { enabled: false })).resolves.toEqual({
      provider: { id: "m1" },
    });
    expect(calls[0].url).toBe("/api/admin/media-providers/m1");
    expect(calls[0].init.method).toBe("PATCH");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ enabled: false });
  });

  it("DELETEs one provider", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ ok: true, data: { deletedProviderId: "m1" } }), { status: 200 });
      }),
    );

    await expect(adminApi.mediaProviders.remove("m1")).resolves.toEqual({ deletedProviderId: "m1" });
    expect(calls[0].url).toBe("/api/admin/media-providers/m1");
    expect(calls[0].init.method).toBe("DELETE");
  });

  it("turns a failure envelope into an ApiClientError that keeps fieldErrors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ok: false,
              error: {
                code: "validation_failed",
                message: "Bad input",
                fieldErrors: { specs: ["capability is required"] },
              },
            }),
            { status: 400 },
          ),
      ),
    );

    const err = await adminApi.mediaProviders
      .create({ name: "n" })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect((err as ApiClientError).code).toBe("validation_failed");
    expect((err as ApiClientError).status).toBe(400);
    expect((err as ApiClientError).fieldErrors).toEqual({ specs: ["capability is required"] });
  });
});
