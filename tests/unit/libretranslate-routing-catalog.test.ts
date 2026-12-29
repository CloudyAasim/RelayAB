/**
 * tests/unit/libretranslate-routing-catalog.test.ts
 *
 * The LibreTranslate service's public path, host/CORS routing, catalogue
 * presentation and admin configuration surface.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createPlan } from "@/lib/db/plans";
import { createUser } from "@/lib/db/users";
import { buildModelCatalog } from "@/lib/docs/catalog";
import { pathAllowed } from "@/lib/host-routing";
import { isCorsPathname } from "@/lib/http/cors";
import { executeTool } from "@/lib/assistant/tools";
import { DICTS } from "@/lib/i18n/dict";

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), "utf-8");

describe("LibreTranslate public routing", () => {
  it("is an API-surface path and never a console-surface path", () => {
    const map = { apiHost: "api.example.com", consoleHost: "platform.example.com" };
    expect(pathAllowed("api", "/libretranslate/translate")).toBe(true);
    expect(pathAllowed("api", "/libretranslate/languages")).toBe(true);
    expect(pathAllowed("api", "/api/libretranslate/detect")).toBe(true);
    expect(pathAllowed("console", "/libretranslate/translate")).toBe(false);
    expect(pathAllowed("console", "/api/libretranslate/translate")).toBe(false);
  });

  it("carries CORS headers like the other public prefixes", () => {
    expect(isCorsPathname("/libretranslate/translate")).toBe(true);
    expect(isCorsPathname("/api/libretranslate/languages")).toBe(true);
    expect(isCorsPathname("/libretranslate-other")).toBe(false);
  });

  it("is rewritten from /libretranslate/* to its internal route", () => {
    const config = read("next.config.mjs");
    expect(config).toContain('source: "/libretranslate/:path*"');
    expect(config).toContain('destination: "/api/libretranslate/:path*"');
    const route = read("src", "app", "api", "libretranslate", "[...path]", "route.ts");
    expect(route).toContain("handleLibreTranslateRequest");
  });
});

describe("LibreTranslate in the user catalogue", () => {
  beforeEach(() => {
    __resetDbForTest();
  });

  it("is listed under other providers with its public path, not as a chat model", async () => {
    const plan = await createPlan({
      name: "LibreTranslate",
      kind: "local",
      localType: "libretranslate",
      baseUrl: "https://lt.example.com",
    });
    const cat = await buildModelCatalog({ allowedPlanIds: [plan.id] });
    expect(cat.otherProviders).toEqual([
      {
        id: plan.id,
        name: "LibreTranslate",
        localModel: "",
        localType: "libretranslate",
        publicPath: "/libretranslate",
      },
    ]);
    expect(cat.models.some((m) => m.planId === plan.id)).toBe(false);
  });

  it("is hidden from accounts that were not granted it", async () => {
    await createPlan({
      name: "LibreTranslate",
      kind: "local",
      localType: "libretranslate",
      baseUrl: "https://lt.example.com",
    });
    const cat = await buildModelCatalog({ allowedPlanIds: [] });
    expect(cat.otherProviders).toEqual([]);
  });
});

describe("LibreTranslate admin and assistant configuration", () => {
  it("has both-language labels and form fields", () => {
    for (const locale of ["zh-CN", "en"] as const) {
      expect(DICTS[locale]["admin.plans.localType.libretranslate"]).toBeTruthy();
      expect(DICTS[locale]["admin.plans.libretranslate.baseUrl"]).toBeTruthy();
      expect(DICTS[locale]["admin.plans.libretranslate.baseUrl.hint"]).toBeTruthy();
      expect(DICTS[locale]["admin.plans.libretranslate.apiKey"]).toBeTruthy();
      expect(DICTS[locale]["admin.plans.libretranslate.endpointHint"]).toBeTruthy();
    }
  });

  it("renders upstream fields instead of the model/pool editor for that type", () => {
    const form = read("src", "app", "(admin)", "admin", "other-providers", "OtherProviderForm.tsx");
    expect(form).toContain('localType === "libretranslate"');
    expect(form).toContain("admin.plans.libretranslate.baseUrl");
    expect(form).toContain("admin.plans.libretranslate.apiKey");
    expect(form).toContain("payload.baseUrl");
    const page = read("src", "app", "(admin)", "admin", "other-providers", "page.tsx");
    expect(page).toContain('=== "libretranslate"');
    expect(page).toContain("/libretranslate");
    expect(page).toContain("service.hasApiKey");
  });

  it("lists a LibreTranslate service to the assistant with its address and public path", async () => {
    __resetDbForTest();
    const admin = await createUser({
      username: "lt-admin",
      password: "correct horse battery",
      displayName: "lt-admin",
      role: "admin",
    });
    const plan = await createPlan({
      name: "LibreTranslate",
      kind: "local",
      localType: "libretranslate",
      baseUrl: "https://lt.example.com",
      apiKey: "lt-key",
    });
    const result = await executeTool("list_other_providers", "{}", {
      user: { ...admin!, timezone: "shanghai" },
    } as never);
    expect(result.ok).toBe(true);
    const data = JSON.parse(result.content) as Array<Record<string, unknown>>;
    const item = data.find((entry) => entry.id === plan.id);
    expect(item).toMatchObject({
      name: "LibreTranslate",
      localType: "libretranslate",
      baseUrl: "https://lt.example.com",
      hasApiKey: true,
      publicPath: "/libretranslate",
    });
    expect(JSON.stringify(item)).not.toContain("lt-key");
  });
});
