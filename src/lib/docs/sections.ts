/**
 * src/lib/docs/sections.ts
 *
 * The two documentation outlines. Each doc surface (public / user, admin) is
 * split into one page per section so long, single-page walls of cards become a
 * navigable set of pages with prev/next.
 *
 * This module knows *which chapters exist* and what they are called. It knows
 * nothing about what the operator has written — that is `lib/docs/custom.ts`,
 * which depends on this file and not the other way round, so there is no cycle
 * between the two.
 *
 * Labels are resolved through `t()` at call time — the keys are written as
 * literals so `tests/unit/i18n-usage.test.ts` still sees every one of them.
 */

export interface DocChildLink {
  /** The page id, which is also its anchor on the chapter. */
  id: string;
  label: string;
}

import type { ReactNode } from "react";

export interface DocSection {
  id: string;
  label: string;
  /**
   * A rendered body, when the caller already has one.
   *
   * The admin reference is built from components, not from the prose the user
   * guide lives in; carrying the node on the chapter lets both surfaces use the
   * same reader instead of the admin keeping a second one.
   */
  content?: ReactNode;
  /**
   * The operator's own pages filed under this chapter.
   *
   * Indented under the chapter in the outline rather than given a chapter of
   * their own, because a note about rate limits belongs where somebody looks
   * for the rate limit, not in an appendix they have to know exists.
   */
  children?: DocChildLink[];
}

export type TFn = (key: string, vars?: Record<string, string | number>) => string;

const USER_SECTION_IDS = [
  "start",
  // Search is its own endpoint and its own billing unit. Filing it under
  // "start" would leave the price and the errors nowhere to live; filing it
  // under "media" would be wrong in both directions.
  "search",
  // The four chat protocols share one page: OpenAI Chat Completions,
  // Anthropic Messages, Gemini and Responses are four ways to reach the same
  // gateway, and as four separate chapters each was too short to stand alone
  // while the outline became a wall of protocol tabs.
  "protocols",
  // The realtime surface. Its own chapter because it is a different kind of
  // thing: a WebSocket with an event protocol on it, not a request that comes
  // back with an answer. A client that speaks it needs to find how to connect.
  "realtime",
  "models",
  // The balance, as a chapter of its own. It used to sit at the bottom of the
  // OpenAI chapter, which put "how much do I have" underneath "how to send a
  // conversation" — two different questions, asked at different moments, by
  // different people. The first is read once while wiring something up; the
  // second is asked again every time something runs out.
  "credits",
  "media",
  // A subscription plan is a whole upstream account passed through verbatim,
  // not a model call the gateway shapes. It is documented beside media because
  // both are "call the vendor's own surface through this relay", and a client
  // author wiring up an MPlan looks here.
  "plans",
  // Two model calls that are not conversations. Their own chapter because
  // neither of them is a conversation, and filing them under "media" would be
  // wrong in the same way filing search under "start" was.
  "vectors",
  // The live catalogue: what this deployment serves, read from the provider
  // tables on every request. It is a chapter rather than a wall above the
  // document, because a wall is the first thing every reader scrolls past and
  // the last thing they come back to.
  "catalog",
  // The operator's own guide. The only id here that can be absent from the
  // outline: a deployment with nothing written has no such guide, and an
  // outline entry pointing at nothing is worse than a shorter outline.
  "parameters",
] as const;
export type UserDocId = (typeof USER_SECTION_IDS)[number];

/**
 * Old chapter slugs that now live inside a merged chapter.
 *
 * Deep links and bookmarks to `/docs/openai`, `/docs/anthropic`,
 * `/docs/endpoints` and the rest keep landing on the page that absorbed them
 * instead of bouncing to the index. They are not in the outline and not in the
 * generated index — only a resolver for incoming URLs.
 */
const LEGACY_USER_DOC_IDS: Readonly<Record<string, UserDocId>> = {
  endpoints: "start",
  sdks: "start",
  openai: "protocols",
  anthropic: "protocols",
  gemini: "protocols",
  responses: "protocols",
};

/**
 * The chapters `DocsContent` renders.
 *
 * Excludes the two that are not a `section === "…"` branch of that component:
 * the catalogue is its own component, and the operator's chapter has no
 * built-in prose at all. Naming the difference is what stops a `catalog` that
 * reaches `DocsContent` from falling through to the last branch and rendering
 * the media page under a heading about models.
 */
export type ProseUserDocId = Exclude<UserDocId, "catalog" | "parameters">;

/**
 * The document is two guides, and a reader picks one.
 *
 * It used to be one list of ten tabs, and that is the shape the complaint came
 * from: the chapters that answer "how do I call this" sat shoulder to shoulder
 * with the chapter holding a 327-row voice table, so opening the document meant
 * choosing from a list that had nothing to do with each other.
 *
 * Splitting them is not a cosmetic grouping. The two halves are read for
 * different reasons and at different moments — the integration guide once, while
 * wiring something up; the parameters guide repeatedly, while choosing a value —
 * and only the second one is long enough to need paging.
 */
export type GuideId = "integration" | "parameters" | "admin";

export const INTEGRATION_GUIDE = "integration" satisfies GuideId;

/** Exported for tests: the exact slugs the admin docs outline accepts. */
export const ADMIN_SECTION_IDS = [
  "overview",
  // The system settings page: the three options on it and what each does.
  "settings",
  "providers",
  // A subscription plan is an upstream account with its own quota, forwarded
  // verbatim rather than shaped by the gateway. It sits beside providers
  // because it is the other way an upstream gets configured, and it is the one
  // whose header policy can 401 a request that a provider row would not.
  "plans",
  "faces",
  "routes",
  "mapping",
  "quota",
  "media",
  // The judge's own source, rendered from scripts/spec-check.ts. It lives on its
  // own page because it is ~1,400 lines — a reference to read or copy, not part
  // of the protocol prose. It stays immediately after `media`: the judge is
  // what checks the protocol, and the two are read together.
  "spec-check",
  // Search is a capability the operator runs, not a field of a provider. It
  // has its own backend, its own price and its own failure modes, so it gets
  // its own chapter rather than a paragraph in the media one.
  "search",
  "usage",
  "trouble",
  "ops",
  // How to use the assistant, which is a page about the assistant rather than
  // about the gateway. It is separate from the user documentation on purpose:
  // what the assistant can change, and what it cannot, is a question only the
  // person standing behind the relay has.
  "assistant",
] as const;
export type AdminDocId = (typeof ADMIN_SECTION_IDS)[number];

export const USER_DOC_DEFAULT: UserDocId = "start";
export const ADMIN_DOC_DEFAULT: AdminDocId = "overview";

export function isUserDocId(value: string): value is UserDocId {
  return (USER_SECTION_IDS as readonly string[]).includes(value);
}

/**
 * The chapter a URL slug means: a current id, or the merged chapter that
 * absorbed an old one. `null` for anything else.
 */
export function resolveUserDocId(value: string): UserDocId | null {
  if (isUserDocId(value)) return value;
  return LEGACY_USER_DOC_IDS[value] ?? null;
}

export function isAdminDocId(value: string): value is AdminDocId {
  return (ADMIN_SECTION_IDS as readonly string[]).includes(value);
}

/** Every user-doc chapter id, in outline order. */
export const USER_SECTION_ID_LIST: readonly string[] = USER_SECTION_IDS;

/** The i18n key each built-in chapter's label comes from, in outline order. */
const USER_LABEL_KEYS = [
  "docs.nav.start",
  "docs.nav.search",
  "docs.nav.protocols",
  "docs.nav.realtime",
  "docs.nav.models",
  "docs.nav.credits",
  "docs.nav.media",
  "docs.nav.plans",
  "docs.nav.vectors",
  "docs.nav.catalog",
  // The operator's guide is not a chapter among these any more — it is one of
  // the two guides the document is split into, and it carries its own paging.
  // The id stays in the list so `/docs/parameters` is a real route and the
  // generated index has an id to compare against.
  "docs.guide.parameters",
] as const;

/**
 * The built-in chapters, in outline order, without any operator pages attached.
 *
 * `custom.ts` layers the operator's pages onto this; nothing else needs to know
 * the two halves exist.
 */
export function userDocSections(t: TFn): Omit<DocSection, "children">[] {
  return USER_LABEL_KEYS.map((key, i) => ({ id: USER_SECTION_IDS[i], label: t(key) }));
}

/**
 * The question each chapter answers, keyed by chapter id.
 *
 * A tab title says *which* chapter; it does not say *why this is the one you
 * want*, and a reader who lands in the wrong chapter cannot tell from the title
 * alone. So each chapter carries its own question, and a missing one is absent
 * from the map rather than rendered as an empty line.
 *
 * Written as literal keys rather than a template, so the strings are greppable
 * and the dictionary can be checked for keys nothing resolves.
 */
const CHAPTER_ANSWER_KEYS: Readonly<Record<string, string>> = {
  start: "docs.chapter.answers.start",
  search: "docs.chapter.answers.search",
  protocols: "docs.chapter.answers.protocols",
  realtime: "docs.chapter.answers.realtime",
  models: "docs.chapter.answers.models",
  credits: "docs.chapter.answers.credits",
  media: "docs.chapter.answers.media",
  plans: "docs.chapter.answers.plans",
  vectors: "docs.chapter.answers.vectors",
};

export function userChapterAnswers(t: TFn): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, key] of Object.entries(CHAPTER_ANSWER_KEYS)) out[id] = t(key);
  return out;
}

export function adminDocSections(t: TFn): DocSection[] {  return [
    { id: "overview", label: t("admin.docs.nav.overview") },
    { id: "settings", label: t("admin.docs.nav.settings") },
    { id: "providers", label: t("admin.docs.nav.providers") },
    { id: "plans", label: t("admin.docs.nav.plans") },
    { id: "faces", label: t("admin.docs.nav.faces") },
    { id: "routes", label: t("admin.docs.nav.routes") },
    { id: "mapping", label: t("admin.docs.nav.mapping") },
    { id: "quota", label: t("admin.docs.nav.quota") },
    { id: "media", label: t("admin.docs.nav.media") },
    { id: "spec-check", label: t("admin.docs.nav.specCheck") },
    { id: "search", label: t("admin.docs.nav.search") },
    { id: "usage", label: t("admin.docs.nav.usage") },
    { id: "trouble", label: t("admin.docs.nav.trouble") },
    { id: "ops", label: t("admin.docs.nav.ops") },
    { id: "assistant", label: t("admin.docs.nav.assistant") },
  ];
}

/**
 * True when `pathname` is a docs index or a *known* section page.
 *
 * The authenticated docs surfaces sit behind a `loading.tsx`, so the response
 * starts streaming before the page can `redirect()`/`notFound()` — both get
 * swallowed into a 200. Middleware runs first, so it is the only place that can
 * turn an unknown slug into a real redirect.
 */
export function isKnownDocsPath(pathname: string): boolean {
  const match = /^\/(?:admin\/docs|dashboard\/docs|docs)\/([^/]+)\/?$/.exec(pathname);
  if (!match) return true;
  const slug = match[1];
  return resolveUserDocId(slug) !== null || isAdminDocId(slug);
}
