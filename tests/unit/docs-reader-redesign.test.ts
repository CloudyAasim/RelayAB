/**
 * Regression coverage for the rebuilt single documentation reader and the
 * concise task-oriented chapter bodies.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DICTS } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf8");

const APP = read("src", "components", "docs", "UserDocsApp.tsx");
const BLOCKS = read("src", "components", "docs", "DocBlocks.tsx");
const INTEGRATION = read("src", "components", "docs", "IntegrationDocs.tsx");
const PUBLIC_FRAME = read("src", "components", "docs", "PublicDocsFrame.tsx");
const USER_SCREEN = read("src", "app", "(user)", "dashboard", "docs", "UserDocsScreen.tsx");
const ADMIN_SCREEN = read("src", "app", "(admin)", "admin", "docs", "AdminDocsScreen.tsx");
const USER_CONTENT = read("src", "app", "(user)", "dashboard", "docs", "DocsContent.tsx");
const CONCISE = read("src", "app", "(user)", "dashboard", "docs", "DocsContentConcise.tsx");
const ADMIN_CONTENT = read("src", "app", "(admin)", "admin", "docs", "AdminDocsContent.tsx");
const ADMIN_CONCISE = read("src", "app", "(admin)", "admin", "docs", "AdminDocsContentConcise.tsx");
const PARAMETERS = read("src", "app", "(user)", "dashboard", "docs", "DocsParameters.tsx");

describe("one documentation reader for public, user and admin surfaces", () => {
  it("shares the reader instead of maintaining three shells", () => {
    expect(INTEGRATION).toContain('import { UserDocsApp } from "./UserDocsApp";');
    expect(PUBLIC_FRAME).toContain("<IntegrationDocs");
    expect(USER_SCREEN).toContain("<IntegrationDocs");
    expect(ADMIN_SCREEN).toContain("<UserDocsApp");
    expect(ADMIN_SCREEN).toContain('searchLabel={t("docs.search")}');
    expect(APP).toContain("label={searchLabel}");
  });

  it("has no duplicate page title, summary paragraph or large previous/next cards", () => {
    expect(APP).not.toContain("pageTitle");
    expect(APP).not.toContain("pageDescription");
    expect(APP).not.toContain("{!onParameters && (prevChapter || nextChapter) && (");
    expect(ADMIN_SCREEN).not.toContain("pageTitle");
    expect(USER_SCREEN).not.toContain("pageTitle");
  });

  it("uses a compact left index on desktop and a focus-trapped Sheet on mobile", () => {
    expect(APP).toContain("lg:grid-cols-[14.5rem_minmax(0,1fr)]");
    expect(APP).toContain("lg:sticky lg:top-14");
    expect(APP).toContain("groups.map((group) => (");
    expect(APP).toContain("showSearch");
    expect(APP).toContain("<Input");
    expect(APP).toContain("<Sheet open={navOpen} onOpenChange={setNavOpen}>");
    expect(APP).toContain("<SheetTrigger asChild>");
    expect(APP).toContain("<SheetContent");
    expect(APP).toContain("aria-describedby={undefined}");
    expect(APP).toContain("lg:hidden");
    expect(APP).toContain("hidden min-w-0 lg:sticky");
    expect(APP).not.toContain("fixed bottom-5 right-5");
    expect(APP).not.toMatch(/navOpen[\s\S]{0,80}<aside/);
  });

  it("keeps one main landmark: the shared reader is not nested inside another main", () => {
    expect(APP).not.toContain("<main");
    expect(PUBLIC_FRAME).toContain("<main");
    expect(APP).toContain('className="min-w-0"');
  });

  it("keeps URL history, refresh sync, deep links and chapter scroll behavior", () => {
    expect(APP).toContain("window.history.pushState(null, \"\", next)");
    expect(APP).toContain('window.addEventListener("popstate", sync)');
    expect(APP).toContain("toolsRef.current?.scrollIntoView");
    expect(APP).toContain("cleanPath === rootPath");
    expect(APP).toContain("const chapterExists = (id: string): boolean =>");
    expect(APP).toContain("chapterExists(initial) ? initial");
    expect(APP).toContain("[initial, initialPage, guides, catalogue]");
    expect(APP).toContain("onSelectChapter={toIntegration}");
    expect(APP).toContain("onSelectPage={toParameters}");
    expect(APP).toContain("cleanPath === rootPath");
    expect(APP).toContain("const fallback = chapterExists(initial)");
    expect((APP.match(/setQuery\(""\)/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(APP).toContain("scroll-mt-14");
    expect(APP).toContain("md:scroll-mt-16");
    expect(APP).not.toContain("bodyRef.current?.scrollIntoView");
  });

  it("keeps search, custom pages and copy failure recovery in the shared shell", () => {
    expect(APP).toContain("const onParameters = chapter === PARAMETERS_SECTION && pages.length > 0;");
    expect(APP).toContain("searchLabel");
    expect(APP).toContain('role="tabpanel"');
    expect(APP).toContain("onClick={copyPage}");
    expect(APP).toContain("useCopyFeedback");
    expect(APP).toContain("CopyFeedback");
    expect(APP).toContain("copyFailed");
    expect(APP).not.toMatch(/\balert\(/);
  });
});

describe("default quick start and protocol selection", () => {
  const start = CONCISE.slice(
    CONCISE.indexOf('if (section === "start") {'),
    CONCISE.indexOf('if (section === "concepts") {'),
  );

  it("leads with the real endpoint, auth header and one copyable example", () => {
    expect(start).toContain("openaiBase}/chat/completions");
    expect(start).toContain('<EndpointLine label={t("docs.openai.baseUrl")} value={openaiBase} />');
    expect(start).toContain("curl ${openaiBase}/chat/completions");
    expect(start).toContain("Authorization: Bearer $RELAYAB_KEY");
    expect(start).toContain('t("docs.openai.example")');
    expect(start).toContain("Snippet");
    expect(start).toContain('t("docs.start.replace")');
    expect(start).toContain('t("dashboard.createKey.button")');
    expect(start).toContain('t("docs.start.browseModels")');
    expect(start).toContain("href=\"/dashboard/keys\"");
    expect(start).toContain("basePath}/models");
    expect(start).toContain('t("docs.basics.warning")');
    expect(start).not.toContain("docs.basics.line1");
    expect(start).not.toContain("docs.basics.line2");
    expect(start).not.toContain("docs.basics.line3");
    expect(start).not.toContain("docs.basics.line4");
    expect(start).not.toContain("docs.anthropic.title");
    expect(start).not.toContain("docs.gemini.title");
    expect(start).not.toContain("docs.responses.title");
  });

  it("switches protocol URL, auth and example together", () => {
    const picker = CONCISE.slice(
      CONCISE.indexOf("function ProtocolPicker"),
      CONCISE.indexOf("export function DocsContentConcise"),
    );
    expect(picker).toContain("active: DocProtocol");
    expect(picker).toContain("onProtocolChange: (protocol: DocProtocol) => void");
    expect(picker).toContain("onClick={() => onProtocolChange(item.id)}");
    expect(picker).not.toContain("useState<ProtocolId>(\"openai\")");
    expect(picker).toContain('role="tablist"');
    expect(picker).toContain("aria-selected={on}");
    expect(picker).toContain('role="tabpanel"');
    expect(picker).toContain("openaiBase}/chat/completions");
    expect(picker).toContain("curl ${openaiBase}/chat/completions");
    expect(picker).toContain("openaiBase}/responses");
    expect(picker).toContain("curl ${openaiBase}/responses");
    expect(picker).toContain("anthropicBase}/v1/messages");
    expect(picker).toContain("curl ${anthropicBase}/v1/messages");
    expect(picker).toContain("baseUrl}/v1beta/models/YOUR_MODEL_ID:generateContent");
    expect(picker).toContain('curl -X POST "${baseUrl}/v1beta/models/YOUR_MODEL_ID:generateContent"');
    expect(picker).toContain("endpoint: openaiBase");
    expect(picker).toContain("endpoint: anthropicBase");
    expect(picker).not.toContain("endpoint: `${openaiBase}/chat/completions`");
    expect(picker).toContain("Authorization: Bearer $RELAYAB_KEY");
    expect(picker).toContain("x-api-key: $RELAYAB_KEY");
    expect(picker).toContain("x-goog-api-key: $RELAYAB_KEY");
  });
});

describe("concise task pages and mobile code containment", () => {
  it("uses flat task blocks instead of stacked cards in user and admin concise modes", () => {
    expect(CONCISE).toContain("DocTask");
    expect(CONCISE).not.toContain("CardHeader");
    expect(ADMIN_CONCISE).toContain("DocTask");
    expect(ADMIN_CONCISE).not.toContain("CardHeader");
    expect(BLOCKS).toContain("sr-only");
    expect(BLOCKS).toContain("lg:not-sr-only lg:block");
  });

  it("keeps the full modes and their security/billing details available", () => {
    expect(USER_CONTENT).toContain("DocsContentConcise");
    expect(USER_CONTENT).toContain("docs.openai.errors");
    expect(USER_CONTENT).toContain("docs.search.servicesTitle");
    expect(USER_CONTENT).toContain("docs.anthropic.sdk");
    expect(ADMIN_CONTENT).toContain("ProtocolReference");
    expect(ADMIN_CONTENT).toContain("SpecCheckReference");
    expect(CONCISE).toContain("docs.basics.warning");
    expect(CONCISE).toContain("docs.concepts.security");
    expect(CONCISE).toContain("docs.search.billing");
    expect(CONCISE).toContain("docs.media.billing");
    expect(CONCISE).toContain("docs.plans.billing");
    expect(CONCISE).toContain("docs.vectors.billing");
  });

  it("uses readable text sizes and lets the mobile directory reopen after selection", () => {
    expect(APP).not.toContain("text-[11px]");
    expect(BLOCKS).not.toContain("text-[11px]");
    expect(CONCISE).not.toContain("text-[11px]");
    expect(USER_CONTENT).not.toContain("text-[11px]");
    expect(ADMIN_CONCISE).not.toContain("text-[11px]");
    expect(ADMIN_CONTENT).not.toContain("text-[11px]");
    expect(PARAMETERS).not.toContain("text-[11px]");
    expect(APP).toContain("onOpenChange={setNavOpen}");
    expect(APP).toContain("<SheetTrigger asChild>");
  });

  it("keeps common media examples first and folds the remaining endpoints on demand", () => {
    const conciseMedia = CONCISE.slice(
      CONCISE.indexOf('if (section === "media") {'),
      CONCISE.indexOf('if (section === "plans") {'),
    );
    expect(conciseMedia).toContain('t("docs.media.image")');
    expect(conciseMedia).toContain('t("docs.media.video")');
    expect(conciseMedia).toContain('t("docs.media.moreEndpoints")');
    expect(conciseMedia).toContain("<DocDetails");
    expect(conciseMedia).toContain('t("docs.media.billing")');
    expect(conciseMedia).not.toContain('docs.media.voicePicker');
    const conciseCommon = conciseMedia.slice(0, conciseMedia.indexOf("<DocDetails"));
    expect(conciseCommon).toContain('t("docs.media.image")');
    expect(conciseCommon).toContain('t("docs.media.video")');
    expect(conciseCommon).not.toContain('t("docs.media.edit")');
    expect(conciseMedia.slice(conciseMedia.indexOf("<DocDetails"))).toContain('"docs.media.edit"');

    const fullMedia = USER_CONTENT.slice(
      USER_CONTENT.indexOf('if (section === "media") {'),
      USER_CONTENT.indexOf('if (section === "plans") {'),
    );
    expect(fullMedia).toContain("<DocDetails");
    const fullCommon = fullMedia.slice(0, fullMedia.indexOf("<DocDetails"));
    expect(fullCommon).toContain('t("docs.media.image")');
    expect(fullCommon).toContain('t("docs.media.video")');
    expect(fullCommon).not.toContain('t("docs.media.edit")');
    for (const key of [
      "docs.media.image",
      "docs.media.video",
      "docs.media.edit",
      "docs.media.jobs",
      "docs.media.tts",
      "docs.media.stt",
      "docs.media.translate",
      "docs.media.music",
      "docs.media.voices",
      "docs.media.billing",
    ]) {
      expect(fullMedia, `full media lost ${key}`).toContain(`t("${key}")`);
    }
    expect(fullMedia).toContain('t("docs.media.voicesNote")');
  });

  it("keeps pale docs panels readable and uses foreground text for warnings", () => {
    expect(BLOCKS).toContain("export function DocWarning");
    expect(BLOCKS).toContain("text-foreground");
    expect(BLOCKS).not.toContain("text-warning-foreground");
    expect(USER_CONTENT).not.toContain("text-warning-foreground");
    expect(ADMIN_CONTENT).not.toContain("text-warning-foreground");
    expect(CONCISE).toContain("bg-muted/60");
    expect(USER_CONTENT).toContain("bg-muted/60");
    expect(CONCISE).toContain("min-w-0 items-end");
    expect(USER_CONTENT).toContain("min-w-0 items-end");
  });

  it("links admin quickstart and chapter actions to canonical routes only", () => {
    for (const source of [ADMIN_CONTENT, ADMIN_CONCISE]) {
      for (const href of [
        "/admin/settings",
        "/admin/providers",
        "/admin/accounts/users",
        "/dashboard/models",
        "/admin/usage",
        "/admin/providers/plans",
        "/admin/providers/media",
        "/admin/providers/search",
      ]) {
        expect(source, `missing ${href}`).toContain(`href="${href}"`);
      }
      for (const oldHref of ["/admin/plans", "/admin/media-providers", "/admin/search"]) {
        expect(source, `still links ${oldHref}`).not.toContain(`href="${oldHref}"`);
      }
    }
  });

  it("defines the new quick-start and media copy in both locales", () => {
    const keys = [
      "docs.start.replace",
      "docs.start.browseModels",
      "docs.media.moreEndpoints",
      "admin.docs.quickstart.step1",
      "admin.docs.quickstart.step2",
      "admin.docs.quickstart.step3",
      "admin.docs.quickstart.step4",
      "admin.docs.quickstart.step5",
    ];
    for (const locale of ["zh-CN", "en"] as const) {
      for (const key of keys) {
        expect(DICTS[locale][key], `${locale} is missing ${key}`).toBeTruthy();
      }
    }
  });

  it("keeps long code inside its own 320px scroll block", () => {
    expect(CONCISE).toContain("max-w-full overflow-x-auto");
    expect(USER_CONTENT).toContain("max-w-full overflow-x-auto");
    expect(PARAMETERS).toContain("prose-pre:max-w-full");
    expect(PARAMETERS).toContain("prose-pre:overflow-x-auto");
    expect(CONCISE).toContain("select-all break-all");
  });
});
