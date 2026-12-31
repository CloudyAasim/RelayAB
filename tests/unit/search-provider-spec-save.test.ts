/**
 * tests/unit/search-provider-spec-save.test.ts
 *
 * Saving a protocol (spec) on a search provider — including a row created
 * before the protocol existed (spec = '').
 *
 * The form must be able to open such a row with its template prefilled, keep
 * the operator's address when the template has none (SearXNG), and report bad
 * JSON instead of a network error. The repository must let a legacy row be
 * edited/toggled without failing "spec is required" forever.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { __resetDbForTest, run } from "@/lib/db/sqlite";
import {
  getSearchProviderById,
  SearchProviderValidationError,
  updateSearchProvider,
} from "@/lib/db/search-providers";
import { SEARXNG_TEMPLATE } from "@/lib/search/templates";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

function insertLegacyRow(id: string, kind: string, baseUrl: string): void {
  run(
    `INSERT INTO search_providers
       (id, name, kind, base_url, encrypted_api_key, enabled, priority,
        credits_per_call, spec, service_id, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      "自建 SearXNG",
      kind,
      baseUrl,
      "",
      1,
      1,
      1,
      "",
      "searxng",
      "2026-01-01T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
    ],
  );
}

beforeEach(() => {
  __resetDbForTest();
});

describe("updating a search provider that predates the protocol", () => {
  it("stores the built-in template on the first edit instead of rejecting the write", async () => {
    insertLegacyRow("legacy", "searxng", "http://relay-search.web:8080");

    const updated = await updateSearchProvider("legacy", { enabled: false });

    expect(updated?.enabled).toBe(false);
    expect(updated?.baseUrl).toBe("http://relay-search.web:8080");
    expect(updated?.spec).toEqual(SEARXNG_TEMPLATE.spec);
  });

  it("upgrades a legacy whole-endpoint vendor without doubling its path", async () => {
    insertLegacyRow("legacy", "tavily", "https://api.tavily.com/search");
    run("UPDATE search_providers SET encrypted_api_key = 'cipher' WHERE id = 'legacy'");

    const updated = await updateSearchProvider("legacy", { enabled: false });

    expect(updated?.baseUrl).toBe("https://api.tavily.com/search");
    expect(updated?.spec?.transport.path).toBe("");
  });

  it("keeps an explicitly supplied spec and the existing address", async () => {
    insertLegacyRow("legacy", "searxng", "http://relay-search.web:8080");
    const custom = {
      specVersion: 1,
      vendor: "searxng",
      transport: {
        method: "GET",
        path: "/search",
        query: { q: "$.query", format: "json" },
      },
      response: {
        items: "$.results",
        fields: { title: "$.title", url: "$.url", snippet: "$.content" },
      },
    };

    const updated = await updateSearchProvider("legacy", { spec: custom });

    expect(updated?.spec).toEqual(custom);
    expect(updated?.baseUrl).toBe("http://relay-search.web:8080");
    expect((await getSearchProviderById("legacy"))?.spec).toEqual(custom);
  });

  it("still refuses an unknown kind that has no template and no spec", async () => {
    insertLegacyRow("legacy", "custom-vendor", "https://search.example");

    await expect(updateSearchProvider("legacy", { enabled: false })).rejects.toBeInstanceOf(
      SearchProviderValidationError,
    );
  });
});

describe("the search provider form can save the protocol", () => {
  const FORM = read("src", "features", "admin", "providers", "search", "SearchProviderForm.tsx");
  const DICT = read("src", "lib", "i18n", "dict.ts");

  it("prefills a missing spec from the built-in template for that kind", () => {
    expect(FORM).toContain("initialSpecText(provider)");
    expect(FORM).toContain("specForLegacyRow(provider.kind, provider.baseUrl)");
  });

  it("keeps the existing address when the template has none (SearXNG)", () => {
    expect(FORM).toContain("if (templateBase || !baseUrl.trim()) setBaseUrl(templateBase);");
  });

  it("keeps the operator's display name while editing", () => {
    expect(FORM).toContain("if (!editing || !name.trim())");
  });

  it("uses the same framed protocol editor style as the media provider form", () => {
    expect(FORM).toContain(
      'className="space-y-3 rounded-md border border-border bg-muted/20 p-3"',
    );
    expect(FORM).toContain("admin.searchProviders.specHint");
    expect(FORM).toContain("admin.searchProviders.specTemplate");
    expect(FORM).toContain('<Select');
    expect(FORM).toContain('id="search-provider-spec-template"');
    expect(FORM).toContain('className="bg-background font-mono text-xs leading-relaxed"');
    expect(FORM).not.toContain("text-primary hover:underline");
  });

  it("reports invalid JSON as a protocol error rather than a network failure", () => {
    expect(FORM).toContain('t("admin.searchProviders.specInvalidJson")');
    expect(DICT).toContain('"admin.searchProviders.specInvalidJson": "协议（spec）必须是合法的 JSON。"');
    expect(DICT).toContain(
      '"admin.searchProviders.specInvalidJson": "The protocol (spec) must be valid JSON."',
    );
  });
});
