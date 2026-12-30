import { describe, it, expect, vi, afterEach } from "vitest";
import { z } from "zod";
import { ApiError, errorResponse, fail, ok, readBody, zodFieldErrors } from "@/lib/http/api";
import { ApiClientError, apiFetch } from "@/lib/client/api";
import { existsSync } from "node:fs";
import { join } from "node:path";

describe("internal API envelope", () => {
  it("wraps success data", async () => {
    const res = ok({ value: 1 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, data: { value: 1 } });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("wraps failures with code, message and optional field errors", async () => {
    const res = fail("validation_failed", "Bad input", 400, { fieldErrors: { name: ["required"] } });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      ok: false,
      error: { code: "validation_failed", message: "Bad input", fieldErrors: { name: ["required"] } },
    });
  });

  it("maps Zod issues to field errors and standard validation code", async () => {
    const schema = z.object({ name: z.string().min(1, "name required") });
    const payload = new Request("http://localhost/api/x", { method: "POST", body: JSON.stringify({ name: "" }) });
    await expect(readBody(payload, schema)).rejects.toMatchObject({
      code: "validation_failed",
      status: 400,
      fieldErrors: { name: ["name required"] },
    });
    expect(zodFieldErrors(schema.safeParse({ name: "" }).error!)).toEqual({ name: ["name required"] });
  });

  it("keeps known errors actionable and hides unknown exception text", async () => {
    const known = errorResponse(new ApiError("forbidden", "Admin required", 403));
    expect(known.status).toBe(403);
    expect(await known.json()).toEqual({ ok: false, error: { code: "forbidden", message: "Admin required" } });

    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const unknown = errorResponse(new Error("sqlite: secret path"));
    spy.mockRestore();
    const body = await unknown.json();
    expect(unknown.status).toBe(500);
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).not.toContain("sqlite");
  });
});

describe("client apiFetch", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns data from the success envelope", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, data: { id: "a" } }), { status: 200 }),
    ));
    await expect(apiFetch<{ id: string }>("/api/example")).resolves.toEqual({ id: "a" });
  });

  it("throws ApiClientError with code and fieldErrors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(
        JSON.stringify({ ok: false, error: { code: "validation_failed", message: "Bad", fieldErrors: { name: ["required"] } } }),
        { status: 400 },
      ),
    ));
    let caught: unknown;
    try {
      await apiFetch("/api/example", { method: "POST", body: {} });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ApiClientError);
    expect(caught).toMatchObject({
      status: 400,
      code: "validation_failed",
      fieldErrors: { name: ["required"] },
    });
  });
});

describe("route inventory after unification", () => {
  const root = process.cwd();
  const route = (...parts: string[]) => join(root, "src", "app", "api", ...parts, "route.ts");

  it("uses the canonical /api/me namespace instead of /api/user", () => {
    expect(existsSync(route("me", "keys"))).toBe(true);
    expect(existsSync(route("me", "profile"))).toBe(true);
    expect(existsSync(route("me", "search-test"))).toBe(true);
    expect(existsSync(route("user"))).toBe(false);
    expect(existsSync(route("admin", "search", "test"))).toBe(false);
  });

  it("keeps probes and auth endpoints on their canonical names", () => {
    expect(existsSync(route("probes", "chat"))).toBe(true);
    expect(existsSync(route("probes", "media"))).toBe(true);
    expect(existsSync(route("probes", "search"))).toBe(true);
    expect(existsSync(route("probes", "raw"))).toBe(true);
    expect(existsSync(route("probes", "upstream"))).toBe(true);
    expect(existsSync(route("auth", "password"))).toBe(true);
    expect(existsSync(route("auth", "change-password"))).toBe(false);
    expect(existsSync(route("admin", "search", "settings"))).toBe(true);
  });

  it("leaves the external gateway surfaces untouched", () => {
    expect(existsSync(route("v1", "chat", "completions"))).toBe(true);
    expect(existsSync(route("v1", "responses"))).toBe(true);
    expect(existsSync(route("anthropic", "v1", "messages"))).toBe(true);
    expect(existsSync(route("v1beta", "models"))).toBe(true);
  });

  it("provider probe routes answer with the shared envelope", () => {
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    const testRoute = readFileSync(route("admin", "providers", "[id]", "test"), "utf-8");
    const modelsRoute = readFileSync(route("admin", "providers", "[id]", "models"), "utf-8");
    expect(testRoute).toContain("defineRoute");
    expect(testRoute).toContain("return ok({");
    expect(modelsRoute).toContain("defineRoute");
    expect(modelsRoute).toContain("return ok({");
  });
});
