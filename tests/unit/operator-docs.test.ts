/**
 * tests/unit/operator-docs.test.ts
 *
 * The operator's own documentation, filed *inside* the document.
 *
 * Four things have to hold at once, and each has a way of quietly failing:
 *
 *  - a page belongs to a **chapter**, and appears at the end of it, because an
 *    appendix nobody finds is the same as not writing it;
 *  - the fallback chapter is **absent** until something lands in it, so a
 *    deployment with no custom pages looks exactly like one that never heard of
 *    the feature;
 *  - the body is **markdown through the same escaping path** as the built-in
 *    pages, because an admin writing prose is not an admin writing markup;
 *  - the outline must never be **served from a cache that predates the save**,
 *    because a page that appears on one visit and is gone on the next is worse
 *    than a page that never appeared.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  validatePage,
  sortDocPages,
  visibleDocPages,
  hasVisibleDocPages,
  userDocOutline,
  userDocGuides,
  PARAMETERS_SECTION,
} from "@/lib/docs/custom";
import { DICTS } from "@/lib/i18n/dict";
import { ASSISTANT_PAGE_READ_LIMIT } from "@/lib/assistant/docs-reader";
import { renderDocPagesDiff } from "@/lib/assistant/diff";
import { docPageAdvice } from "@/lib/assistant/tools";
import { markdownToHtml } from "@/lib/markdown";
import { AdminSettingsUpdateSchema } from "@/lib/api/contracts/admin";

const SECTIONS = readFileSync(join(process.cwd(), "src", "lib", "docs", "sections.ts"), "utf-8");
const CUSTOM = readFileSync(join(process.cwd(), "src", "lib", "docs", "custom.ts"), "utf-8");
const APP = readFileSync(
  join(process.cwd(), "src", "components", "docs", "UserDocsApp.tsx"),
  "utf-8",
);
const FRAME = readFileSync(
  join(process.cwd(), "src", "components", "docs", "PublicDocsFrame.tsx"),
  "utf-8",
);
const NEXT_CONFIG = readFileSync(join(process.cwd(), "next.config.mjs"), "utf-8");
const NOTES = readFileSync(
  join(process.cwd(), "src", "app", "(user)", "dashboard", "docs", "DocsParameters.tsx"),
  "utf-8",
);
const INTEGRATION = readFileSync(
  join(process.cwd(), "src", "components", "docs", "IntegrationDocs.tsx"),
  "utf-8",
);
const FORM = readFileSync(
  join(process.cwd(), "src", "app", "(admin)", "admin", "settings", "DocsPagesForm.tsx"),
  "utf-8",
);
const SECTIONS_SRC = readFileSync(
  join(process.cwd(), "src", "lib", "docs", "sections.ts"),
  "utf-8",
);
const CONTENT = readFileSync(
  join(process.cwd(), "src", "app", "(user)", "dashboard", "docs", "DocsContent.tsx"),
  "utf-8",
);
const READER = readFileSync(join(process.cwd(), "src", "lib", "assistant", "docs-reader.ts"), "utf-8");
const DIFF = readFileSync(join(process.cwd(), "src", "lib", "assistant", "diff.ts"), "utf-8");
const TOOLS = readFileSync(join(process.cwd(), "src", "lib", "assistant", "tools.ts"), "utf-8");
// The apply path's rules, from both files they live in — see the note in
// `assistant-protocol-sync.test.ts`. The route delegates to `checkProposal`, and
// a rule that lives only in the module is invisible to the propose tools.
const ACTION_ROUTE =
  readFileSync(
    join(process.cwd(), "src", "app", "api", "assistant", "actions", "[id]", "route.ts"),
    "utf-8",
  ) +
  "\n" +
  readFileSync(
    join(process.cwd(), "src", "lib", "assistant", "proposal-validation.ts"),
    "utf-8",
  );
const API = readFileSync(join(process.cwd(), "src", "app", "api", "admin", "settings", "route.ts"), "utf-8");

/** The outline only ever needs to know labels, not real translations. */
const t = (key: string) => key;

const ROOT = process.cwd();

/** Every source file under `dir`, as repo-relative posix paths. */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (rel: string): void => {
    for (const entry of readdirSync(join(ROOT, rel), { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (/\.tsx?$/.test(entry.name)) out.push(child);
    }
  };
  walk(dir);
  return out;
}

describe("where a page goes", () => {
  const pages = [
    { id: "limits", title: "限流", body: "…" },
    { id: "pick", title: "选型建议", body: "…" },
    { id: "loose", title: "杂记", body: "…" },
    { id: "draft", title: "草稿", body: "…", hidden: true },
  ];

  it("all of them, in one chapter, in the order they were written", () => {
    // The version that let each page name a built-in chapter scattered the
    // operator's prose through the document. Then a reader looking for the rate
    // limit had to know which chapter somebody had filed it under, and the
    // operator had to decide that on every page. One chapter, one place to look.
    //
    // The order is the one `compareText` produces: the same on every machine.
    // It used to be `localeCompare`, which follows the *ambient* locale — pinyin
    // on a machine with a Chinese locale, code points on the CI runner, which
    // has no UTF-8 locale set. The same deployment showed its pages in two
    // different orders depending on where it ran, and this test only ever saw
    // the one its own machine produced.
    expect(visibleDocPages(pages).map((p) => p.id)).toEqual(["loose", "pick", "limits"]);
  });

  it("and the order does not depend on the order the rows came back in", () => {
    // The rows come from a database, so their order is whatever the query
    // returned. The reading order is decided by the sort, not by the rows.
    const shuffled = [pages[2], pages[0], pages[1], pages[3]];
    expect(visibleDocPages(shuffled).map((p) => p.id)).toEqual(
      visibleDocPages(pages).map((p) => p.id),
    );
  });

  it("a draft is in none of it", () => {
    expect(visibleDocPages(pages).map((p) => p.id)).not.toContain("draft");
  });

  it("and the chapter has a slug of its own, so the outline can carry it", () => {
    expect(PARAMETERS_SECTION).toBe("parameters");
  });

  it("the type has no chapter field, so the decision cannot be re-made by accident", () => {
    // Not a behaviour test: a type that no longer has the field is what stops
    // this coming back. If a page can be filed under a chapter again, the whole
    // argument above starts over.
    const TYPES = readFileSync(join(ROOT, "src", "lib", "db", "settings.ts"), "utf-8");
    const docPage = TYPES.slice(TYPES.indexOf("export interface DocPage"));
    expect(docPage.slice(0, docPage.indexOf("}"))).not.toMatch(/\bsection\??:/);
  });
});

describe("the parameters guide, and what the assistant can do with it", () => {
  it("a page longer than the assistant can read is said out loud on approval", () => {
    // Storage allows 60,000 characters and the reader cuts at 20,000, so the
    // band between them is silent: the page saves, a browser renders it whole,
    // and the assistant gets half of it with a marker at the end. The shape a
    // 327-row voice list takes, and something an admin can approve by accident.
    const long = "x".repeat(ASSISTANT_PAGE_READ_LIMIT + 1);
    const diff = renderDocPagesDiff(
      [],
      [{ id: "voices", title: "音色", body: long }],
      "test",
    );
    expect(diff).toContain("voices");
    expect(diff).toMatch(/助手读它时会被截断/);

    // …and a page that fits says nothing, because a warning on every save is
    // a warning nobody reads.
    const fits = "y".repeat(100);
    expect(renderDocPagesDiff([], [{ id: "limits", title: "限流", body: fits }], "t")).not.toContain(
      "截断",
    );
  });

  it("and the model is told, not only the admin", () => {
    // The person who can fix it is the model: it chose the page. The diff only
    // reaches whoever happens to approve, which may be later and may not be
    // the author.
    const long = "x".repeat(ASSISTANT_PAGE_READ_LIMIT + 1);
    const said = docPageAdvice([{ id: "voices", title: "音色", body: long }]);
    expect(said, "a page past the limit said nothing").toBeDefined();
    expect(said!.tooLongForAssistant).toEqual([
      { id: "voices", chars: ASSISTANT_PAGE_READ_LIMIT + 1, limit: ASSISTANT_PAGE_READ_LIMIT },
    ]);
    expect(said!.advice).toContain("拆成多页");
    // Silence when there is nothing to say: a warning on every save is a warning
    // nobody reads.
    expect(docPageAdvice([{ id: "limits", title: "限流", body: "短" }])).toBeUndefined();
    // …and the propose path actually hands it back.
    expect(TOOLS).toMatch(/\.\.\.\(advice \? \{ advice \} : \{\}\),/);
  });

  it("and the limit it warns about is the reader's, not a second copy", () => {
    // Two copies of 20 000 drift, and the drift is invisible until a page lands
    // in the gap.
    expect(READER).toMatch(/export const ASSISTANT_PAGE_READ_LIMIT = MAX_PAGE_CHARS;/);
    expect(DIFF).toMatch(/import \{ ASSISTANT_PAGE_READ_LIMIT \} from "\.\/docs-reader";/);
    expect(TOOLS).toMatch(/import \{ ASSISTANT_PAGE_READ_LIMIT \} from "\.\/docs-reader";/);
  });

  it("the AI can still read and propose them, and only an admin may", () => {
    // The whole interface, end to end: list what is there, propose a change,
    // and have the apply route re-check it — because a proposal and its
    // approval can be a day apart.
    for (const name of ["list_doc_pages", "propose_doc_pages"]) {
      expect(TOOLS, `${name} is not offered to the model`).toContain(`name: "${name}"`);
      expect(TOOLS, `${name} is not admin-gated`).toMatch(
        // The refusal became a key into the two-language table in `tool-text.ts` when
        // the wording moved out of `tools.ts`, so the guard names the new shape.
        // The rule it checks is unchanged: these two are admin-only.
        new RegExp(`case "${name}":\\s*\\n\\s*if \\(!isAdmin\\) return fail\\(ctx, "adminOnly"\\)`),
      );
    }
    expect(ACTION_ROUTE, "the apply route does not re-validate the pages").toMatch(
      /claimed\.kind === "doc_pages\.update"/,
    );
    expect(ACTION_ROUTE).toMatch(/validatePage\(page\)/);
    // …and it re-renders both reader surfaces, or the change is saved and
    // invisible until somebody reloads hard.
    expect(ACTION_ROUTE).toMatch(/revalidatePath\("\/docs", "layout"\)/);
    expect(ACTION_ROUTE).toMatch(/revalidatePath\("\/dashboard\/docs", "layout"\)/);
  });
});

describe("the integration guide renders what it says it renders", () => {
  it("every chapter is reached by its own name", () => {
    // `media` used to be whatever fell past the last `if`, so any chapter id
    // this component did not recognise came out as the media page — under the
    // media page's heading, with its own examples, looking entirely plausible.
    // Nothing hits that today because the two non-prose ids are routed away
    // above it, but the type that would have caught it is erased at runtime,
    // and the next chapter added without a branch would land there silently.
    for (const id of [
      "start",
      "concepts",
      "search",
      // The four protocol chapters were merged into one page; the old slugs
      // resolve to it in `sections.ts`.
      "protocols",
      "models",
      "credits",
      "media",
      "plans",
      "vectors",
    ]) {
      expect(CONTENT, `no branch renders the "${id}" chapter`).toMatch(
        new RegExp(`if \\(section === "${id}"\\) \\{`),
      );
    }
    // The merged pages still render every protocol's prose, inside the one branch.
    const protocols = CONTENT.slice(
      CONTENT.indexOf('if (section === "protocols") {'),
      CONTENT.indexOf('if (section === "credits") {'),
    );
    for (const key of ["docs.openai.title", "docs.anthropic.title", "docs.gemini.title", "docs.responses.title"]) {
      expect(protocols, `protocols page lost ${key}`).toContain(key);
    }
    // start absorbed the endpoint table and the SDK samples.
    const start = CONTENT.slice(
      CONTENT.indexOf('if (section === "start") {'),
      CONTENT.indexOf('if (section === "concepts") {'),
    );
    expect(start).toContain("docs.url.title");
    expect(start).toContain("docs.python.title");
    // concepts is the Explanation page that gives the four moving parts names.
    const concepts = CONTENT.slice(
      CONTENT.indexOf('if (section === "concepts") {'),
      CONTENT.indexOf('if (section === "search") {'),
    );
    for (const key of [
      "docs.concepts.routingTitle",
      "docs.concepts.protocolsTitle",
      "docs.concepts.billingTitle",
      "docs.concepts.securityTitle",
    ]) {
      expect(concepts, `concepts page lost ${key}`).toContain(key);
    }
    // And the fallthrough says so, rather than rendering something plausible.
    expect(CONTENT).not.toMatch(/^\s*\/\/ media\s*$/m);
    expect(CONTENT).toMatch(/docs\.unknown\.title/);
  });

  it("and the two OpenAI-shaped chapters say they share a base instead of repeating one", () => {
    // They always did share it: both are served under one `/v1` and
    // authenticated the same way. Carried as two props, the reader compared two
    // identical code blocks and found a copy-paste slip. One sentence is both
    // shorter and the actual information.
    expect(CONTENT, "the duplicate base prop is back").not.toMatch(/responsesBase/);
    expect(INTEGRATION, "the duplicate base prop is back").not.toMatch(/responsesBase/);
    expect(APP, "the duplicate base prop is back").not.toMatch(/responsesBase/);
    // The Responses chapter points at the OpenAI one instead of re-printing it.
    expect(CONTENT).toMatch(/t\("docs\.responses\.sameAsOpenai"\)/);
    expect(CONTENT).not.toMatch(/label=\{t\("docs\.responses\.header"\)\}/);
    // …and the OpenAI chapter says which chapter it is shared with, so the
    // claim is findable from either side.
    expect(CONTENT).toMatch(/t\("docs\.openai\.sharesBase"\)/);
  });
  it("no longer opens a chapter with a question about what it answers", () => {
    // The per-chapter "this chapter answers…" line was removed: a Diátaxis
    // outline already says what kind of page you are opening, and the repeated
    // question was noise above every chapter's prose.
    expect(SECTIONS_SRC).not.toMatch(/userChapterAnswers|CHAPTER_ANSWER_KEYS|chapter\.answers/);
    for (const lang of ["zh-CN", "en"] as const) {
      expect(
        Object.keys(DICTS[lang]).filter((key) => key.startsWith("docs.chapter.answers.")),
        `${lang} still carries chapter answer copy`,
      ).toEqual([]);
    }
    expect(APP).not.toContain("{subtitle}");
    expect(APP).not.toMatch(/const answer =/);
  });

  it("merges the chapters into a guide and a reference", () => {
    // Four Diátaxis buckets split the material too thin; the merged split is
    // the usage guide (first run, concepts, task chapters) and the reference.
    expect(SECTIONS_SRC).toContain('export type GuideId = "guide" | "reference";');
    expect(SECTIONS_SRC).toMatch(/export const USER_GUIDE_CHAPTERS/);
    expect(SECTIONS_SRC).toMatch(/export const ADMIN_GUIDE_CHAPTERS/);
    expect(SECTIONS_SRC).toMatch(
      /guide: \["start", "concepts", "search", "media", "plans", "vectors"\]/,
    );
    expect(SECTIONS_SRC).toMatch(
      /guide: \["quickstart", "concepts", "providers", "plans", "media", "search", "assistant"\]/,
    );
    expect(SECTIONS_SRC).toMatch(/reference: \["protocols", "models", "credits", "catalog"\]/);
    expect(SECTIONS_SRC).toMatch(/reference: \["overview", "usage"\]/);
  });

  it("offers prev/next over the same filtered chapters the outline renders", () => {
    expect(APP).toMatch(/const prevChapter = chapterIndex > 0 \? chapters\[chapterIndex - 1\] : null;/);
    expect(APP).toMatch(
      /chapterIndex >= 0 && chapterIndex < chapters\.length - 1 \? chapters\[chapterIndex \+ 1\] : null;/,
    );
    expect(APP).toMatch(/onClick=\{\(\) => prevChapter && toIntegration\(prevChapter\.id\)\}/);
    expect(APP).toMatch(/onClick=\{\(\) => nextChapter && toIntegration\(nextChapter\.id\)\}/);
  });

  it("and the compact previous/next controls are hidden while a parameters page is open", () => {
    expect(APP).toMatch(/const onParameters = chapter === PARAMETERS_SECTION && pages\.length > 0;/);
    expect(APP).toMatch(/\{!onParameters && \(\s*<div className="hidden min-w-0 items-center gap-1 lg:flex">/);
  });

  it("and the copy and compact navigation controls share one row above the prose", () => {
    // The old large card pair below the prose is gone; the nearby toolbar is
    // now the one place for copy and chapter navigation.
    const copy = APP.indexOf("onClick={copyPage}");
    const panel = APP.indexOf('role="tabpanel"');
    const nav = APP.indexOf("!onParameters && (");
    expect(copy).toBeGreaterThan(-1);
    expect(panel).toBeGreaterThan(-1);
    expect(nav).toBeGreaterThan(-1);
    expect(copy).toBeLessThan(panel);
    expect(nav).toBeLessThan(panel);
    expect(APP).not.toContain("{!onParameters && (prevChapter || nextChapter) && (");
  });
});

describe("the web-search chapter", () => {
  it("reads like the OpenAI-shaped chapters: an example, a body, a response", () => {
    // It used to be eight bullet lines of prose, with no example anywhere. A
    // reader cannot call an endpoint from a description of it, and this
    // deployment's other chapters all show a `curl` they can paste. So the
    // chapter carries the same parts they do.
    const branch = CONTENT.slice(
      CONTENT.indexOf('if (section === "search") {'),
      CONTENT.indexOf('if (section === "protocols") {'),
    );
    expect(branch, "the search chapter disappeared").toContain('if (section === "search") {');
    // A runnable example, both ways in.
    expect(branch).toMatch(/<CodeBlock[\s\S]*openaiBase\}\/search/);
    expect(branch).toMatch(/query.*limit.*5/);
    // The request and the response, as bodies a reader can compare against
    // what their client sends and gets.
    expect(branch).toContain("docs.search.requestBody");
    expect(branch).toContain("docs.search.responseBody");
    expect(branch).toMatch(/"object": "search"/);
    // And the error envelope, because a client that handles OpenAI's errors
    // should not need a second parser for this endpoint.
    expect(branch).toContain("docs.search.errorsShape");
    expect(branch).toMatch(/insufficient_quota/);
    // The one thing the endpoint promises that is easy to forget to write
    // down: the balance rides in the headers.
    expect(branch).toMatch(/x-ratelimit-/);
  });

  it("and its keys are all in the dictionary, in both languages", () => {
    // A key nothing resolves renders as the key itself — a line of
    // `docs.search.examplePost` in the middle of a chapter.
    for (const key of [
      "docs.search.line1",
      "docs.search.sharesBase",
      "docs.search.baseUrl",
      "docs.search.header",
      "docs.search.examplePost",
      "docs.search.exampleGet",
      "docs.search.requestTitle",
      "docs.search.requestBody",
      "docs.search.requestHint",
      "docs.search.responseTitle",
      "docs.search.responseBody",
      "docs.search.responseHint",
      "docs.search.balanceHeader",
      "docs.search.balanceHint",
      "docs.search.billing",
      "docs.search.errorsTitle",
      "docs.search.errorsBody",
      "docs.search.errorsShape",
      "docs.search.errorsTypeHint",
      "docs.search.errorsQuotaTip",
      "docs.search.note",
      "docs.search.assistant",
    ]) {
      expect(DICTS["zh-CN"][key], `${key} is missing in zh-CN`).toBeTruthy();
      expect(DICTS.en[key], `${key} is missing in en`).toBeTruthy();
    }
  });
});

describe("the outline", () => {
  it("is the two merged guides, always offered", () => {
    // The document was ten tabs in a row, with the chapter that explains how to
    // call this sitting next to the chapter holding a 327-row voice table. The
    // merged split gives the usage guide and the reference each their own home,
    // without four thin buckets.
    const withPages = userDocGuides(t, pages);
    expect(withPages.map((g) => g.id)).toEqual(["guide", "reference"]);
    // Only reference carries the operator's pages; the guide is built-in
    // chapters and nothing else.
    for (const g of withPages) {
      if (g.id === "reference") {
        expect(g.pages).toHaveLength(2);
        expect(g.chapters.length).toBeGreaterThan(0);
      } else {
        expect(g.pages).toHaveLength(0);
        expect(g.chapters.length).toBeGreaterThan(0);
      }
      expect(g.countLabel, `${g.id} has no count label`).toBeTruthy();
    }
    expect(withPages[0].chapters.map((c) => c.id)).toEqual([
      "start",
      "concepts",
      "search",
      "media",
      "plans",
      "vectors",
    ]);
    expect(withPages[1].chapters.map((c) => c.id)).toEqual([
      "protocols",
      "models",
      "credits",
      "catalog",
    ]);
    // **Both, always.** Hiding an empty side left readers looking at the old
    // flat list, so the switch itself is the structure.
    for (const nothing of [undefined, [], [{ id: "x", title: "X", body: "…", hidden: true }]]) {
      const guides = userDocGuides(t, nothing as never);
      expect(guides.map((g) => g.id)).toEqual(["guide", "reference"]);
      // The empty one is offered, not filled in: nothing written means no pages.
      expect(guides[1].pages).toHaveLength(0);
    }
  });

  it("the grouped index is unconditional, and says what is on each side", () => {
    // Both guides are always offered as compact groups, and the group heading
    // carries its label and count while the search is idle.
    expect(APP).toMatch(/groups\.map\(\(group\) => \(/);
    expect(APP).toMatch(/\{group\.label\}/);
    expect(APP).toMatch(/\{group\.countLabel\}/);
    // **Strings, resolved on the server.** The counts and labels are finished
    // in `userDocGuides`; passing functions into a client component's props
    // would make `/docs` answer 500 while the build and tests stayed green.
    expect(APP, "a function is being passed to a client component").not.toMatch(
      /guide\w*Label:\s*\(/,
    );
    expect(INTEGRATION, "a function is being passed to a client component").not.toMatch(
      /guide\w*Label=\{\(/,
    );
    expect(CUSTOM).toMatch(/t\("docs\.guide\.mixed", \{ chapters: chapters\.length, pages: guidePages\.length \}\)/);
    expect(CUSTOM).toMatch(/t\("docs\.guide\.chapters", \{ n: chapters\.length \}\)/);
  });

  it("keeps chapter links and reference pages in the same grouped index", () => {
    // Reference is where lookup lives, so the operator's parameter pages sit
    // inside that group next to the built-in reference chapters.
    expect(APP).toMatch(/const onParameters = chapter === PARAMETERS_SECTION && pages\.length > 0;/);
    expect(APP).toMatch(/\{group\.pages\.length > 0 && \(/);
    expect(APP).toMatch(/\{parametersLabel\}/);
    expect(APP).toContain("onSelectPage={toParameters}");
  });

  it("and a deep link resolves to the owning guide and chapter", () => {
    expect(APP).toMatch(/const findGuideForChapter = \(id: string\): GuideId =>/);
    expect(APP).toMatch(/guides\.find\(\(guide\) => guide\.chapters\.some\(\(chapter\) => chapter\.id === id\)\)\?\.id \?\?/);
    // The page within the reference guide travels in the query, because the
    // route is one segment deep and a second segment would mean a second route.
    expect(APP).toMatch(/\$\{basePath\}\/\$\{PARAMETERS_SECTION\}\?p=\$\{encodeURIComponent\(id\)\}/);
  });
  const pages = [
    { id: "limits", title: "限流", body: "…" },
    { id: "pick", title: "选型建议", body: "…" },
  ];

  it("puts every operator page in one chapter, after the built-ins", () => {
    const ids = userDocOutline(t, pages).map((s) => s.id);
    expect(ids).toEqual([
      "start",
      "concepts",
      "search",
      "protocols",
      "models",
      "credits",
      "media",
      // A subscription plan is its own chapter: it forwards a whole upstream
      // account verbatim rather than shaping a model call, so it is documented
      // where a client author wiring an MPlan looks, not under models.
      "plans",
      "vectors",
      "catalog",
      "parameters",
    ]);
    // One chapter, however many pages. Two pages must not become two chapters.
    expect(ids.filter((id) => id === PARAMETERS_SECTION)).toHaveLength(1);
  });

  it("the chapter disappears when the operator has written nothing", () => {
    // A permanent entry saying "there is nothing here" is what makes a custom
    // section look bolted on, and a deployment with nothing written should look
    // exactly as it did before the feature existed.
    for (const nothing of [undefined, [], [{ id: "x", title: "X", body: "…", hidden: true }]]) {
      const outline = userDocOutline(t, nothing as never);
      expect(outline.map((s) => s.id)).not.toContain(PARAMETERS_SECTION);
      expect(outline.every((s) => !s.children)).toBe(true);
    }
  });

  it("it is drawn from the document's own chapter list, not a second one", () => {
    // The outline has to be built with the answer already in hand; a reader that
    // discovers the page afterwards is a reader who saw it vanish.
    expect(CUSTOM).toMatch(/const built = userDocSections\(t\)\.filter\(\(s\) => s\.id !== PARAMETERS_SECTION\)/);
    expect(INTEGRATION).toMatch(/const guides = userDocGuides\(t, docPages\);/);
    expect(INTEGRATION).toMatch(/guides=\{guides\}/);
  });

  it("and the built-in list is not offered its own notes chapter as well", () => {
    // `notes` is in the id list so `/docs/notes` is a real route, but appending
    // it without stripping it first put two identically-labelled tabs in the
    // outline.
    const ids = userDocOutline(t, [{ id: "x", title: "X", body: "…" }]).map((s) => s.id);
    expect(ids.filter((id) => id === PARAMETERS_SECTION)).toHaveLength(1);
  });

  it("and the pages render only through the parameters reader, never inside a built-in one", () => {
    // The version that let a page name its own chapter rendered the operator's
    // prose at the bottom of a built-in chapter, which is how it came to look
    // like it had vanished when the reader moved tab. One chapter, or none.
    expect(APP).toMatch(/const pages = currentGuide\.pages;/);
    expect(APP).toMatch(/onParameters \? \([\s\S]{0,120}<DocsParameters/);
    // There is no branch that renders them alongside `<DocsContent>`.
    expect(APP).not.toMatch(/<DocsContent[\s\S]{0,400}<DocsParameters/);
  });
});

describe("the document is one page, not one route per chapter", () => {
  /**
   * The reported bug: chapters were separate routes, so moving between them was
   * a navigation — a server round trip, a loading boundary, and whatever the
   * router had already fetched. The data was never lost; navigating was the
   * defect.
   *
   * So the chapters are tabs over content that is already in memory. There is
   * no request to be stale, nothing to prefetch and nothing to wait for, which
   * removes the whole class rather than one instance of it.
   */
  it("the index and mobile Sheet contain buttons rather than navigation links", () => {
    // A `<Link>` or an `<a href>` here would be a route change wearing a tab's
    // clothes, and the whole guarantee would be gone.
    const indexStart = APP.indexOf("function DocsIndex(");
    const indexEnd = APP.indexOf("export function UserDocsApp", indexStart);
    const panel = APP.slice(indexStart, indexEnd);
    expect(panel, "no outline panel found").not.toMatch(/<Link\b/);
    expect(panel).not.toMatch(/<a\b/);
    expect(panel).toMatch(/<button\b/);
    // And the panel sits beside the prose, not as a row of tabs above it.
    expect(indexStart, "no index renderer found").toBeGreaterThan(-1);
    expect(APP.indexOf("<aside")).toBeLessThan(APP.indexOf('role="tabpanel"'));
  });

  it("switching updates the url and participates in browser history", () => {
    // Chapter switches are real history entries so back/forward move through
    // the document; the popstate listener below restores the same state.
    expect(APP).toMatch(/window\.history\.pushState\(null, "", next\)/);
    expect(APP).toMatch(/window\.addEventListener\("popstate"/);
    expect(APP).toContain("toolsRef.current?.scrollIntoView");
  });

  it("a deep link still opens the right chapter, and a stale one lands somewhere real", () => {
    // Against the offered tabs, not the configured ones: a deep link to the
    // catalogue on a deployment that does not publish it has to land somewhere.
    expect(APP).toContain("const chapterExists = (id: string): boolean =>");
    expect(APP).toMatch(/chapter\.id === id && \(chapter\.id !== "catalog" \|\| Boolean\(catalogue\)\)/);
    expect(APP).toMatch(/chapterExists\(initial\) \? initial : \(guides\[0\]\?\.chapters\[0\]\?\.id \?\? "start"\)/);
  });

  it("and the back button moves between chapters", () => {
    expect(APP).toMatch(/window\.addEventListener\("popstate"/);
  });

  it("the catalogue is a chapter, not a wall in front of the tabs", () => {
    // Fifteen models of table above the outline meant the first thing every
    // reader saw was a table they had not come for yet, and the first thing
    // they had to scroll past to reach the chapter they wanted.
    expect(APP).toMatch(/chapter === "catalog" \? \(/);
    expect(APP).toMatch(/catalogue \?\? null/);
    // Inside the tab panel, so it is not in the document at all until its own
    // entry is opened — and absent from every other chapter.
    expect(APP.indexOf('chapter === "catalog"')).toBeGreaterThan(APP.indexOf('role="tabpanel"'));
  });

  it("and the tab only exists where there is a catalogue to open", () => {
    // A public deployment can switch its vendor list off, deliberately. A tab
    // that opens onto an empty panel is worse than no tab at all, and this was
    // shipped once: the chapter was in the outline unconditionally and the
    // public surface had nothing to put in it.
    expect(APP).toMatch(/currentGuide\.chapters\.filter\(\(item\) => item\.id !== "catalog" \|\| catalogue\)/);
    expect(APP).toMatch(/guide\.chapters\.some\(\(chapter\) => chapter\.id === id/);
  });

  it("and the chapter slug is still a real route, so old links are not dead", () => {
    expect(APP).toMatch(/basePath: string/);
    expect(FRAME).toMatch(/section: string/);
  });
});

describe("the outline is never stale", () => {
  /**
   * The reader's documentation no longer navigates at all — see the tabbed
   * document above. What is left here is the admin reference, which is still
   * paged, and the server side of both.
   */




  it("the save invalidates the docs trees on the server as well", () => {
    // The other half: prefetch off stops the client from holding a stale
    // payload; this stops anything else from doing the same.
    expect(API).toMatch(/revalidatePath/);
    for (const path of ["/docs", "/dashboard/docs", "/admin/docs"]) {
      expect(API, `${path} is not invalidated`).toContain(`"${path}"`);
    }
  });

  it("and the cache window the bug came from is still there, deliberately", () => {
    // If this is ever set to 0 the two guards above stop being load-bearing and
    // should be revisited; the assertion is here so the change is a decision.
    expect(NEXT_CONFIG).toMatch(/dynamic: 30/);
  });
});

describe("the body is prose, not markup", () => {
  it("goes through the same renderer the built-in pages use", () => {
    // The behaviour is pinned by the two tests below; what matters here is only
    // that the operator's page and the built-in ones share a path. A second
    // renderer would be a second set of escaping rules to get wrong.
    expect(NOTES).toContain("markdownToHtml");
    expect(NOTES).not.toMatch(/__html: page\.body/);
  });

  it("so a script tag in an admin's page is text", () => {
    expect(markdownToHtml("<script>alert(1)</script>")).not.toContain("<script>");
  });

  it("and markdown still works, which is the point of offering it", () => {
    const html = markdownToHtml("## 限流\n\n每分钟 **30** 次。\n\n- 单账号\n- 全站");
    expect(html).toContain("<h2>");
    expect(html).toContain("<strong>30</strong>");
    expect(html).toContain("<li>");
  });

  it("and it pages: one page on screen, never the whole column", () => {
    // It rendered every page in the chapter as one long column, which is fine
    // for two pages and unusable for twenty-four — a 327-row voice table pushed
    // everything above it off the screen, and a reader looking for the Korean
    // voices had to scroll past the Portuguese ones to learn there were any.
    expect(NOTES).toMatch(/const page = pages\[at\];/);
    // The page list lives in the right-side floating outline now; a 24-page
    // guide navigated only by "previous" would be a linear walk with no way to
    // jump to a page you know.
    expect(APP).toMatch(/\{group\.pages\.map\(\(page\) =>/);
    expect(NOTES).toMatch(/docs\.notes\.prev/);
    expect(NOTES).toMatch(/docs\.notes\.next/);
    expect(NOTES).toMatch(/docs\.notes\.pageLabel/);
    // And the whole guide is not rendered behind the one page: this is the
    // defect, so the guard is its absence.
    expect(NOTES).not.toMatch(/\{visible\.map\(\(page\) =>/);
  });
});

describe("what a page may be called, and where it may go", () => {
  it("a bare, routable slug", () => {
    expect(validatePage({ id: "rate-limits", title: "限流", body: "" })).toBeNull();
    expect(validatePage({ id: "a1", title: "x" })).toBeNull();
  });

  it("nothing a reader could mistake for a route", () => {
    for (const id of ["Rate Limits", "../etc", "a/b", "a_b", "-lead", "trail-", ""]) {
      expect(validatePage({ id, title: "x" }), `accepted ${JSON.stringify(id)}`).not.toBeNull();
    }
  });

  it("and a title, because a page with no title is a bare link", () => {
    expect(validatePage({ id: "ok", title: "", body: "…" })).toMatch(/title/);
  });

  it("and a body, capped, because an unbounded one is prose nobody finishes", () => {
    expect(validatePage({ id: "ok", title: "x", body: "…".repeat(60_001) })).toMatch(/body/);
    expect(validatePage({ id: "ok", title: "x", body: "…" })).toBeNull();
  });

  it("the editor refuses to save while a page is unusable", () => {
    // Refusing the whole save, rather than dropping the broken page, so a
    // half-typed page cannot vanish on the way past.
    expect(FORM).toMatch(/if \(busy \|\| !pagesOk\)/);
    expect(FORM).toMatch(/pageProblems\.every/);
  });

  it("but a row nobody filled in does not block the other pages", () => {
    // `addPage` opens a blank row. Someone who adds three pages and fills in
    // one has left two blanks, and under the old rule those two made every
    // other page unsaveable — with the offending row scrolled off the top of a
    // long list and the only symptom a save button that does nothing. Which
    // reads as "my page disappeared", not as "there is a problem".
    expect(FORM).toMatch(/function isBlank\(p: DocPageInput\): boolean/);
    expect(FORM).toContain("if (isBlank(page)) return null;");
  });

  it("and a new page is published unless you say otherwise", () => {
    // It used to default to draft, which meant a page could save correctly and
    // then be invisible — the same thing, from the other end. The object
    // literal, not the comment above it, which explains exactly this.
    const added = FORM.slice(
      FORM.indexOf("export function addDocPageRow"),
      FORM.indexOf("export function patchDocPageRow"),
    );
    const literal = added.match(/\{[^{}]*id: ""[^{}]*\}/)?.[0] ?? "";
    expect(literal, "the new-page literal was not found").not.toBe("");
    expect(literal).not.toMatch(/hidden/);
    expect(FORM).toContain("addDocPageRow(prev, rowKey)");
  });

  it("an abandoned row is not published as an unlinkable entry", () => {
    expect(FORM).toMatch(/\.filter\(\(page\) => page\.id && page\.title\)/);
  });

  it("the server refuses two pages with one id", () => {
    // Two entries at one anchor means the second is unreachable, silently.
    const parsed = AdminSettingsUpdateSchema.safeParse({
      docPages: [
        { id: "same", title: "A", body: "" },
        { id: "same", title: "B", body: "" },
      ],
    });
    expect(parsed.success).toBe(false);
    expect(parsed.success ? "" : parsed.error.issues[0]?.message).toMatch(/重复/);
  });

  it("and the server re-checks the id shape, not just the editor", () => {
    // The editor refusing is a convenience; the endpoint is the boundary. A
    // caller that is not the editor form — a script, an older tab — must be
    // stopped here too.
    expect(
      AdminSettingsUpdateSchema.safeParse({
        docPages: [{ id: "Rate Limits", title: "x", body: "" }],
      }).success,
    ).toBe(false);
    expect(
      AdminSettingsUpdateSchema.safeParse({
        docPages: [{ id: "rate-limits", title: "x", body: "" }],
      }).success,
    ).toBe(true);
  });

  it("and the stored shape has no chapter field, so a stale one is rejected rather than honoured", () => {
    // `.strict()` on the page schema, which is what turns a leftover `section`
    // from an older client into a 400 instead of a silently ignored key.
    const parsed = AdminSettingsUpdateSchema.safeParse({
      docPages: [{ id: "ok", title: "x", body: "", section: "old" }],
    });
    expect(parsed.success).toBe(false);
    expect(parsed.success ? "" : parsed.error.message).toMatch(/section|Unrecognized/i);
  });
});

describe("editing it", () => {
  it("offers a body, a title, a slug, a draft flag and an order", () => {
    for (const field of ["pageBody", "pageTitle", "pageId", "pageHidden"]) {
      expect(FORM, `no ${field}`).toContain(`admin.docsSettings.${field}`);
    }
    expect(FORM).toContain("movePage");
  });

  it("and offers no chapter, because all the pages are one chapter", () => {
    // The dropdown was here for one round. It scattered the operator's prose
    // through the built-in chapters, and every page had to be assigned a home
    // before it would show up anywhere.
    expect(FORM).not.toContain("admin.docsSettings.pageSection");
    expect(FORM).not.toMatch(/\bsection\b/);
  });

  it("and sends no chapter with the page", () => {
    expect(FORM).not.toMatch(/\.\.\.\(f\.section/);
  });

  it("locks the slug once published, because readers link to it", () => {
    // The intent is unchanged: once a page has an anchor, renaming it would
    // break every link anybody ever shared.
    //
    // It used to be asserted as `readOnly={!p.hidden}`, reading "published" as
    // `!hidden`. That made the two flags mean opposite things — `hidden` is
    // "not shown to readers" everywhere else — and `addPage` creates a
    // published row without the flag, so every new page's slug box came up
    // read-only. The id could not be typed, `docsPagesPayload` drops rows with
    // no id, and the page saved and vanished: zero pages, no error.
    expect(FORM).toMatch(/readOnly=\{locked\}/);
    expect(FORM).toContain("const locked = idLocked(p)");
    expect(FORM).toMatch(/return Boolean\(p\.persistedId\);/);
  });

  it("sends the pages to the same endpoint as everything else", () => {
    expect(FORM).toContain("docPagesSavePlan(pages)");
  });
});

describe("a client hook needs a client component", () => {
  /**
   * Found the hard way: `DocsNotes` lost its `"use client"` while gaining a
   * `useT()` call, and every documentation chapter that had an operator page
   * answered 500. Nothing fails at build time, nothing fails in review, and the
   * page still *looks* fine in any test that reads the html — the outline's own
   * json is in the flight payload, so a string search finds the page's title
   * whether or not the page rendered.
   */
  it("every file that calls useT declares \"use client\"", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles("src")) {
      const src = readFileSync(join(ROOT, file), "utf-8");
      if (!/\buseT\b/.test(src)) continue;
      if (!/^\s*["']use client["']/m.test(src)) offenders.push(file);
    }
    expect(offenders, "a server component calling a client hook throws at render time").toEqual([]);
  });

  it("and DocsNotes specifically renders on a server, as its siblings do", () => {
    expect(NOTES).toMatch(/^\s*["']use client["']/m);
  });
});

describe("concise and full reading modes", () => {
  const CONCISE_USER = readFileSync(
    join(ROOT, "src", "app", "(user)", "dashboard", "docs", "DocsContentConcise.tsx"),
    "utf-8",
  );
  const CONCISE_ADMIN = readFileSync(
    join(ROOT, "src", "app", "(admin)", "admin", "docs", "AdminDocsContentConcise.tsx"),
    "utf-8",
  );
  const MODE = readFileSync(join(ROOT, "src", "lib", "docs", "mode.ts"), "utf-8");
  const ADMIN_SCREEN = readFileSync(
    join(ROOT, "src", "app", "(admin)", "admin", "docs", "AdminDocsScreen.tsx"),
    "utf-8",
  );

  it("defaults to concise and remembers the reader's choice", () => {
    expect(MODE).toContain('DOCS_MODE_DEFAULT: DocsMode = "concise"');
    expect(APP).toContain("useState<DocsMode>(DOCS_MODE_DEFAULT)");
    expect(APP).toContain("window.localStorage.getItem(DOCS_MODE_STORAGE_KEY)");
    expect(APP).toContain("window.localStorage.setItem(DOCS_MODE_STORAGE_KEY, next)");
    expect(APP).toContain("aria-pressed={on}");
    expect(APP).toContain('t("docs.mode.concise")');
    expect(APP).toContain('t("docs.mode.full")');
    // The switch sits beside the copy action in both surfaces, because both
    // render this reader.
    expect(APP.indexOf('role="group"')).toBeGreaterThan(-1);
    expect(APP.indexOf("onClick={copyPage}")).toBeGreaterThan(-1);
  });

  it("renders concise content by default and swaps to full content on demand", () => {
    expect(APP).toContain("mode={mode}");
    expect(APP).toContain('mode === "concise" && activeChapter.conciseContent');
    expect(CONTENT).toContain('if (mode === "concise")');
    expect(CONTENT).toContain("DocsContentConcise");
    expect(ADMIN_SCREEN).toContain("AdminDocsContentConcise");
    expect(ADMIN_SCREEN).toContain("conciseContent:");
    // Concise admin pages do not embed the long protocol/spec references.
    expect(CONCISE_ADMIN).not.toContain("ProtocolReference");
    expect(CONCISE_ADMIN).not.toContain("SpecCheckReference");
  });

  it("the user concise pages cover every section and drop the long explanations", () => {
    for (const id of [
      "start",
      "concepts",
      "search",
      "protocols",
      "models",
      "credits",
      "media",
      "plans",
      "vectors",
    ]) {
      expect(CONCISE_USER, `concise "${id}" missing`).toMatch(
        new RegExp(`if \\(section === "${id}"\\) \\{`),
      );
    }
    for (const dropped of [
      "docs.openai.errors",
      "docs.anthropic.sdk",
      "docs.gemini.modelsTitle",
      "docs.credits.ccswitch",
      "docs.credits.headersTitle",
      "docs.search.servicesTitle",
      "docs.search.hostedTitle",
      "docs.search.errorsTitle",
      "docs.fetch.title",
      "docs.media.voicesNote",
      "docs.media.voicePicker",
      "docs.vectors.moderationsNote",
    ]) {
      expect(CONCISE_USER, `concise user docs should not carry ${dropped}`).not.toContain(dropped);
    }
  });

  it("the admin concise pages cover every section and drop the long checklists", () => {
    for (const id of [
      "quickstart",
      "concepts",
      "overview",
      "providers",
      "plans",
      "media",
      "search",
      "usage",
      "assistant",
    ]) {
      expect(CONCISE_ADMIN, `concise "${id}" missing`).toMatch(
        new RegExp(`if \\(section === "${id}"\\) \\{`),
      );
    }
    for (const dropped of [
      "admin.docs.routes",
      "admin.docs.mapping",
      "admin.docs.trouble",
      "admin.docs.specCheck",
      "admin.docs.search.security",
      "admin.docs.search.trouble",
      "admin.docs.usage.rule",
      "admin.docs.assistant.budget",
      "admin.docs.assistant.ask",
    ]) {
      expect(CONCISE_ADMIN, `concise admin docs should not carry ${dropped}`).not.toContain(dropped);
    }
  });

  it("labels the mode switch in both languages", () => {
    for (const key of ["docs.mode.label", "docs.mode.concise", "docs.mode.full"]) {
      expect(DICTS["zh-CN"][key], `${key} missing in zh-CN`).toBeTruthy();
      expect(DICTS.en[key], `${key} missing in en`).toBeTruthy();
    }
  });
});

describe("documentation facts match the current behaviour", () => {
  it("documents plan routing by key, not the removed /v1/plans/<PLAN_ID> path", () => {
    expect(DICTS["zh-CN"]["docs.plans.endpoint"]).not.toContain("任意路径");
    expect(DICTS["zh-CN"]["docs.plans.auth"]).toContain("套餐密钥");
    expect(CONTENT).not.toContain("/plans/<PLAN_ID>");
    expect(CONTENT).not.toContain("/plans/PLAN_ID");
    const concise = readFileSync(
      join(ROOT, "src", "app", "(user)", "dashboard", "docs", "DocsContentConcise.tsx"),
      "utf-8",
    );
    expect(concise).not.toContain("/plans/<PLAN_ID>");
    expect(concise).not.toContain("/plans/PLAN_ID");
  });

  it("does not claim need_content costs more or that rerank always bills output tokens", () => {
    expect(DICTS["zh-CN"]["docs.search.needContentHint"]).not.toContain("费用更高");
    expect(DICTS.en["docs.search.needContentHint"]).not.toContain("costs more");
    expect(DICTS["zh-CN"]["docs.vectors.billing"]).toContain("Cohere");
    expect(DICTS.en["docs.vectors.billing"]).toContain("Cohere");
  });

  it("describes the quota headers as a snapshot, not the post-call balance on every surface", () => {
    expect(DICTS["zh-CN"]["docs.credits.headersTitle"]).not.toContain("每个响应");
    expect(DICTS["zh-CN"]["docs.credits.headersVsEndpoint"]).toContain("快照");
    expect(DICTS.en["docs.credits.headersTitle"]).not.toContain("every response");
    expect(DICTS.en["docs.credits.headersVsEndpoint"]).toContain("snapshot");
  });

  it("keeps the corrected admin-doc statements", () => {
    expect(DICTS["zh-CN"]["admin.docs.quickstart.step4"]).not.toContain("创建接口密钥");
    expect(DICTS.en["admin.docs.quickstart.step4"]).not.toContain("create an API key");
    expect(DICTS["zh-CN"]["admin.docs.quota.point2"]).toContain("usage_buckets");
    expect(DICTS["zh-CN"]["admin.docs.usage.rule5"]).toContain("管理员");
    expect(DICTS.en["admin.docs.usage.rule5"]).toContain("admins");
    expect(DICTS["zh-CN"]["admin.docs.routes.r1.base"]).toContain("api.minimaxi.com");
    expect(DICTS.en["admin.docs.routes.r1.base"]).toContain("api.minimaxi.com");
  });
});

describe("reading order", () => {
  const pages = [
    { id: "b", title: "B", body: "", order: 1 },
    { id: "a", title: "A", body: "", order: 5 },
    { id: "c", title: "C", body: "" },
  ];

  it("follows the order the operator set, and sorts the rest by title", () => {
    // Every page saved through the form carries an order — `movePage` renumbers
    // the whole list. The fallback is for a hand-edited settings row, and
    // title is the only thing left to order by.
    expect(sortDocPages(pages).map((p) => p.id)).toEqual(["b", "a", "c"]);
    expect(sortDocPages([{ id: "z", title: "Z", body: "" }, { id: "a", title: "A", body: "" }]).map((p) => p.id)).toEqual(["a", "z"]);
  });

  it("and a draft is not in the list a reader sees", () => {
    const withDraft = [...pages, { id: "d", title: "D", body: "", hidden: true }];
    expect(visibleDocPages(withDraft).map((p) => p.id)).not.toContain("d");
    expect(hasVisibleDocPages(withDraft)).toBe(true);
    expect(hasVisibleDocPages([{ id: "d", title: "D", body: "", hidden: true }])).toBe(false);
  });

  it("the fallback chapter is last, after every built-in", () => {
    // The behaviour is pinned by the outline test above; this pins the source of
    // that order, so a chapter added to the array cannot land in the wrong place
    // without turning something red.
    const body = SECTIONS.slice(SECTIONS.indexOf("const USER_LABEL_KEYS"));
    // Quoted, because `admin.docs.nav.media` contains `docs.nav.media`.
    expect(body.lastIndexOf('"docs.nav.media"')).toBeGreaterThan(-1);
    expect(body.lastIndexOf('"docs.nav.media"')).toBeLessThan(body.lastIndexOf('"docs.guide.parameters"'));
  });
});
