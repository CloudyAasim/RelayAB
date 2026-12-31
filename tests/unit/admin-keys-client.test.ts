/**
 * tests/unit/admin-keys-client.test.ts
 *
 * The admin key dialog and the row actions used to hand-write their
 * `/api/admin/keys` requests and read `data.ok` off the response themselves.
 * Both now go through `adminApi.keys` -> `apiFetch`.
 *
 * What is pinned here:
 *  - the internal calls are made by the feature client that owns the routes;
 *  - a failure arrives as an `ApiClientError`, its code is localized and its
 *    `fieldErrors` reach the fields they belong to;
 *  - the plaintext key is answered once and dropped when the dialog closes;
 *  - the assistant key marker survives an unchanged rename (the stored value
 *    goes back, not the translation);
 *  - `forceDisabled` keeps its three distinct payloads, and a plan key still
 *    never gets a model narrowing from this form.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";

const SRC = join(process.cwd(), "src");
const read = (...parts: string[]): string => readFileSync(join(SRC, ...parts), "utf-8");

const CREATE = read("features", "admin", "keys", "CreateKeyButton.tsx");
const ACTIONS = read("features", "admin", "keys", "KeyActions.tsx");
const CLIENT = read("features", "admin", "api.ts");

describe("the admin create-key dialog calls the internal API through the feature client", () => {
  it("imports the client instead of fetching", () => {
    expect(CREATE).toContain('import { adminApi } from "@/features/admin/api"');
    expect(CREATE).toContain("adminApi.keys.create(");
    expect(CREATE).not.toMatch(/await fetch\(/);
    expect(CREATE).not.toContain("data.ok");
    expect(CREATE).not.toContain("data.data");
  });

  it("shows the plaintext key once and drops it when the dialog closes", () => {
    expect(CREATE).toContain("setPlainKey(data.plainKey ?? null)");
    // reset() is what both the close button and the dialog dismissal run.
    expect(CREATE).toContain("setPlainKey(null); setError(null); setFieldErrors(null);");
    expect(CREATE).toContain("setOpen(false); reset(); router.refresh();");
    // An accidental dismissal never drops the one-time key or an in-flight create.
    expect(CREATE).toContain("if (plainKey || loading) return;");
  });

  it("resolves the error code and keeps the field sentences", () => {
    expect(CREATE).toContain("ApiClientError");
    expect(CREATE).toContain("apiErrorMessage(t, err.code, err.message)");
    expect(CREATE).toContain("setFieldErrors(err.fieldErrors ?? null)");
    expect(CREATE).toContain('fieldError("label")');
    expect(CREATE).toContain('fieldError("expiresAt")');
    expect(CREATE).toContain('fieldError("allowedModels")');
    expect(CREATE).toContain('t("common.networkError")');
  });
});

describe("the admin key row actions call the same client", () => {
  it("imports the client instead of fetching", () => {
    expect(ACTIONS).toContain('import { adminApi } from "@/features/admin/api"');
    expect(ACTIONS).toContain("adminApi.keys.update(apiKey.id, {");
    expect(ACTIONS).toContain("adminApi.keys.remove(apiKey.id)");
    expect(ACTIONS).not.toMatch(/await fetch\(/);
    expect(ACTIONS).not.toContain("data.ok");
    expect(ACTIONS).not.toContain("json.ok");
  });

  it("keeps the three forceDisabled payloads apart", () => {
    // The key's own switch, the admin override, and lifting the override.
    expect(ACTIONS).toContain("adminApi.keys.toggle(apiKey.id, { enabled })");
    expect(ACTIONS).toContain(
      "adminApi.keys.toggle(apiKey.id, { enabled: false, forceDisabled: true })",
    );
    expect(ACTIONS).toContain("adminApi.keys.toggle(apiKey.id, { forceDisabled: false })");
  });

  it("puts the stored assistant marker back on an unchanged rename", () => {
    expect(ACTIONS).toContain("assistantKeyLabel(apiKey.label, t)");
    expect(ACTIONS).toMatch(/trimmed === displayLabel \? apiKey\.label : trimmed/);
  });

  it("never sends a model narrowing for a plan key", () => {
    expect(ACTIONS).toContain("...(apiKey.planId");
    expect(ACTIONS).toContain("disabled={Boolean(apiKey.planId)}");
    expect(ACTIONS).toContain("allowedModels: editModels");
  });

  it("resolves the error code and keeps the field sentences", () => {
    expect(ACTIONS).toContain("ApiClientError");
    expect(ACTIONS).toContain("apiErrorMessage(t, err.code, err.message)");
    expect(ACTIONS).toContain("setRenameFieldErrors(err.fieldErrors ?? null)");
    expect(ACTIONS).toContain('renameFieldError("label")');
    expect(ACTIONS).toContain('renameFieldError("expiresAt")');
    expect(ACTIONS).toContain('renameFieldError("allowedModels")');
    expect(ACTIONS).toContain('t("common.networkError")');
    // Success soft-refreshes (keeps scroll/expansion); row mutations use the hook.
    expect(ACTIONS).toContain("router.refresh()");
    expect(ACTIONS).toContain("useAdminMutation");
  });
});

describe("adminApi.keys on the wire", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("owns the four routes", () => {
    expect(CLIENT).toContain("keys: {");
    expect(CLIENT).toContain('"/api/admin/keys"');
    expect(CLIENT).toContain("`/api/admin/keys/${id}`");
    expect(CLIENT).toContain("`/api/admin/keys/${id}/toggle`");
  });

  it("POSTs a key and returns the envelope's data, plaintext included", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(
          JSON.stringify({ ok: true, data: { key: { id: "k1" }, plainKey: "sk-relay-x" } }),
          { status: 200 },
        );
      }),
    );

    await expect(
      adminApi.keys.create({ userId: "u1", label: "l", expiresAt: null, allowedModels: ["m"] }),
    ).resolves.toEqual({ key: { id: "k1" }, plainKey: "sk-relay-x" });
    expect(calls[0].url).toBe("/api/admin/keys");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      userId: "u1",
      label: "l",
      expiresAt: null,
      allowedModels: ["m"],
    });
  });

  it("PATCHes one key", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ ok: true, data: { key: { id: "k1" } } }), { status: 200 });
      }),
    );

    await expect(adminApi.keys.update("k1", { label: "renamed" })).resolves.toEqual({
      key: { id: "k1" },
    });
    expect(calls[0].url).toBe("/api/admin/keys/k1");
    expect(calls[0].init.method).toBe("PATCH");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ label: "renamed" });
  });

  it("POSTs the toggle, force flag included", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ ok: true, data: { key: { id: "k1" } } }), { status: 200 });
      }),
    );

    await expect(
      adminApi.keys.toggle("k1", { enabled: false, forceDisabled: true }),
    ).resolves.toEqual({ key: { id: "k1" } });
    expect(calls[0].url).toBe("/api/admin/keys/k1/toggle");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ enabled: false, forceDisabled: true });
  });

  it("DELETEs one key", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ ok: true, data: { deletedKeyId: "k1" } }), { status: 200 });
      }),
    );

    await expect(adminApi.keys.remove("k1")).resolves.toEqual({ deletedKeyId: "k1" });
    expect(calls[0].url).toBe("/api/admin/keys/k1");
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
                fieldErrors: { label: ["label must be 1–64 characters"] },
              },
            }),
            { status: 400 },
          ),
      ),
    );

    const err = await adminApi.keys.update("k1", { label: "" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect((err as ApiClientError).code).toBe("validation_failed");
    expect((err as ApiClientError).status).toBe(400);
    expect((err as ApiClientError).fieldErrors).toEqual({
      label: ["label must be 1–64 characters"],
    });
  });
});
