/**
 * Route-oriented documentation search and URL-backed protocol state.
 *
 * The reader is opened with a chapter in mind or with a path pasted from a
 * client. These tests pin both the pure search vocabulary and the small amount
 * of URL/IME wiring that makes the result selectable.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { translate, type Locale } from "@/lib/i18n/dict";
import {
  docSearchSpecsFor,
  protocolFromSearch,
  searchDocSpecs,
} from "@/lib/docs/search";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf8");
const APP = read("src", "components", "docs", "UserDocsApp.tsx");
const ADMIN_SCREEN = read("src", "app", "(admin)", "admin", "docs", "AdminDocsScreen.tsx");
const ADMIN_CONCISE = read("src", "app", "(admin)", "admin", "docs", "AdminDocsContentConcise.tsx");
const CONCISE = read("src", "app", "(user)", "dashboard", "docs", "DocsContentConcise.tsx");

const USER_CHAPTERS = new Set([
  "start",
  "concepts",
  "search",
  "protocols",
  "models",
  "credits",
  "media",
  "plans",
  "vectors",
  "catalog",
  "parameters",
]);
const ADMIN_CHAPTERS = new Set([
  "quickstart",
  "overview",
  "concepts",
  "providers",
  "plans",
  "media",
  "search",
  "usage",
  "assistant",
]);

const USER_NAV_IDS = [
  "start",
  "concepts",
  "search",
  "protocols",
  "models",
  "credits",
  "media",
  "plans",
  "vectors",
  "catalog",
] as const;

function chapterLabels(locale: Locale): Map<string, string> {
  return new Map(USER_NAV_IDS.map((id) => [id, translate(locale, `docs.nav.${id}`)]));
}

const userSpecs = docSearchSpecsFor("user", USER_CHAPTERS);
const adminSpecs = docSearchSpecsFor("admin", ADMIN_CHAPTERS);

describe("documentation search reaches chapters and protocol examples", () => {
  it.each([
    ["/v1/chat/completions", "protocols", "openai"],
    ["POST /v1/responses", "protocols", "responses"],
    ["https://api.example.test/anthropic/v1/messages", "protocols", "anthropic"],
    ["/v1beta/models", "protocols", "gemini"],
    ["/v1/search", "search", undefined],
    ["/v1/embeddings", "vectors", undefined],
    ["/v1/images/generations", "media", undefined],
  ])("maps %s to its canonical chapter and protocol", (query, chapterId, protocol) => {
    const matches = searchDocSpecs(query, userSpecs);
    expect(matches).toHaveLength(1);
    expect(matches[0].exactPath).toBe(true);
    expect(matches[0].spec.chapterId).toBe(chapterId);
    expect(matches[0].spec.protocol).toBe(protocol);
  });

  it("matches protocol names and ordinary bilingual keywords", () => {
    expect(searchDocSpecs("openai", userSpecs)[0].spec).toMatchObject({
      chapterId: "protocols",
      protocol: "openai",
    });
    expect(searchDocSpecs("Anthropic Messages", userSpecs)[0].spec).toMatchObject({
      chapterId: "protocols",
      protocol: "anthropic",
    });
    expect(searchDocSpecs("图像", userSpecs)[0].spec.chapterId).toBe("media");
    expect(searchDocSpecs("安全", userSpecs).length).toBeGreaterThan(0);
    expect(searchDocSpecs("计费", userSpecs).length).toBeGreaterThan(0);
  });

  it("matches the actual translated chapter titles and protocol labels", () => {
    expect(
      searchDocSpecs(translate("zh-CN", "docs.nav.media"), userSpecs, {
        chapterLabels: chapterLabels("zh-CN"),
      })[0]?.spec.chapterId,
    ).toBe("media");
    expect(
      searchDocSpecs(translate("en", "docs.nav.media"), userSpecs, {
        chapterLabels: chapterLabels("en"),
      })[0]?.spec.chapterId,
    ).toBe("media");
    expect(
      searchDocSpecs(translate("zh-CN", "docs.nav.vectors"), userSpecs, {
        chapterLabels: chapterLabels("zh-CN"),
      })[0]?.spec.chapterId,
    ).toBe("vectors");
    expect(
      searchDocSpecs(translate("en", "docs.openai.title"), userSpecs, {
        translate: (key) => translate("en", key),
      })[0]?.spec,
    ).toMatchObject({ chapterId: "protocols", protocol: "openai" });
  });

  it("keeps admin search inside admin-available chapters and paths", () => {
    expect(adminSpecs.every((spec) => spec.surface === "admin")).toBe(true);
    expect(adminSpecs.some((spec) => spec.chapterId === "protocols")).toBe(false);
    expect(searchDocSpecs("/admin/providers/media", adminSpecs)[0].spec.chapterId).toBe("media");
    expect(searchDocSpecs("/dashboard/usage", adminSpecs)[0].spec.chapterId).toBe("usage");
    expect(searchDocSpecs("/v1/images/generations", adminSpecs)[0].spec.chapterId).toBe("media");
    expect(searchDocSpecs("openai", adminSpecs)[0].spec.chapterId).toBe("providers");
    expect(docSearchSpecsFor("admin", new Set(["concepts"])).map((s) => s.chapterId)).toEqual([
      "concepts",
    ]);
    expect(
      searchDocSpecs(translate("zh-CN", "admin.docs.nav.media"), adminSpecs, {
        chapterLabels: new Map([["media", translate("zh-CN", "admin.docs.nav.media")]]),
      })[0]?.spec.chapterId,
    ).toBe("media");
  });

  it("does not return unrelated chapters for an exact or unknown path", () => {
    expect(searchDocSpecs("/v1/chat/completions", userSpecs)).toHaveLength(1);
    expect(searchDocSpecs("/v1", userSpecs)[0].spec.chapterId).toBe("start");
    expect(searchDocSpecs("/v1/images", userSpecs)[0].spec.chapterId).toBe("media");
    expect(searchDocSpecs("/v1/does-not-exist", userSpecs)).toEqual([]);
    expect(searchDocSpecs("/not/a/real/endpoint", userSpecs)).toEqual([]);
  });
});

describe("search interaction and shareable protocol URLs", () => {
  it("guards single-result Enter with IME composition state and offers a clear action", () => {
    expect(APP).toContain("event.nativeEvent.isComposing");
    expect(APP).toContain("event.keyCode === 229");
    expect(APP).toContain("composingRef.current");
    expect(APP).toContain('event.key !== "Enter" || searchResults.length !== 1');
    expect(APP).toContain("onCompositionStart");
    expect(APP).toContain("onCompositionEnd");
    expect(APP).toContain("onClearSearch");
    expect(APP).toContain("const toolsRef = useRef<HTMLDivElement | null>(null)");
    expect(APP).toContain("toolsRef.current?.scrollIntoView");
    expect(APP).toContain("mb-3 scroll-mt-14 flex min-w-0 items-center gap-2 md:scroll-mt-16");
    expect(APP).not.toContain("bodyRef.current?.scrollIntoView");
    expect(APP).toContain('t("docs.searchNoResults")');
    expect(APP).toContain('t("docs.searchClear")');
    expect(APP).toContain("searchResults.length > 0");
    expect(APP).not.toMatch(/<a\b/);
  });

  it("filters the index by available chapters and passes admin scope explicitly", () => {
    expect(APP).toContain("docSearchSpecsFor(searchSurface, availableChapterIds)");
    expect(APP).toContain("searchDocSpecs(query, specs, { chapterLabels, translate: t })");
    expect(APP).toContain("availableChapterIds.add(entry.id)");
    expect(ADMIN_SCREEN).toContain('searchSurface="admin"');
    expect(APP).toContain("searchSurface?: DocSearchSurface");
  });

  it("keeps protocol selection in the URL and restores it on history/refresh", () => {
    expect(APP).toContain("protocolFromSearch(new URLSearchParams(window.location.search))");
    expect(APP).toContain("protocolFromSearch(searchParams)");
    expect(APP).toContain("protocol=${encodeURIComponent(nextProtocol)}");
    expect(APP).toContain("protocol={protocol}");
    expect(APP).toContain("onProtocolChange={selectProtocol}");
    expect(APP).toContain('window.history.pushState(null, "", next)');
    expect(CONCISE).toContain("active: DocProtocol");
    expect(CONCISE).toContain("onProtocolChange: (protocol: DocProtocol) => void");
    expect(CONCISE).toContain("onClick={() => onProtocolChange(item.id)}");
    expect(CONCISE).toContain("grid grid-cols-2 gap-1 rounded-md bg-muted p-1 md:flex md:flex-wrap");
    expect(CONCISE).toContain("aria-label={item.label}");
    expect(CONCISE).toContain("item.shortLabel");
    expect(protocolFromSearch(new URLSearchParams("protocol=anthropic"))).toBe("anthropic");
    expect(protocolFromSearch(new URLSearchParams("protocol=unknown"))).toBe("openai");
    expect(protocolFromSearch(new URLSearchParams())).toBe("openai");
  });

  it("preserves custom page p and mode/directory controls while searching", () => {
    expect(APP).toContain("const wanted = searchParams.get(\"p\")");
    expect(APP).toContain("initialPage");
    expect(APP).toContain("DOCS_MODE_STORAGE_KEY");
    expect(APP).toContain("<Sheet open={navOpen} onOpenChange={setNavOpen}>");
    expect(APP).toContain("onSelectPage={toParameters}");
    expect(APP).toContain("onSelectChapter={toIntegration}");
  });

  it("keeps the concise admin overview to actionable links", () => {
    expect(ADMIN_CONCISE).toContain('href="/admin/settings"');
    expect(ADMIN_CONCISE).toContain('t("admin.settings.publicUrl")');
    expect(ADMIN_CONCISE).toContain('t("admin.settings.consoleUrl")');
    expect(ADMIN_CONCISE).not.toContain("admin.settings.publicUrlHint");
    expect(ADMIN_CONCISE).not.toContain("admin.settings.consoleUrlHint");
    expect(ADMIN_CONCISE).not.toContain("admin.docsSettings.siteDesc");
  });
});
