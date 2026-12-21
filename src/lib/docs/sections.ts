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
  /** Condensed body for the reader's concise mode. */
  conciseContent?: ReactNode;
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
  // Explanation: how the pieces fit together, separate from the tutorial steps.
  "concepts",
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
 * The four Diátaxis forms, and the guide the reader picks first.
 *
 * A tutorial teaches the first run, how-to guides answer a concrete task,
 * reference is for looking up a value, and explanation describes how the
 * pieces fit. The split keeps a 327-row voice table out of the list a reader
 * scans while wiring up their first request.
 */
export type GuideId = "tutorials" | "how-to" | "reference" | "explanation";

/** Diátaxis groups for the user guide, in reading order. */
export const USER_GUIDE_CHAPTERS: Readonly<Record<GuideId, readonly UserDocId[]>> = {
  tutorials: ["start"],
  "how-to": ["search", "realtime", "media", "plans", "vectors"],
  reference: ["protocols", "models", "credits", "catalog"],
  explanation: ["concepts"],
};

/** Diátaxis groups for the admin guide, in reading order. */
export const ADMIN_GUIDE_CHAPTERS: Readonly<Record<GuideId, readonly AdminDocId[]>> = {
  tutorials: ["quickstart"],
  "how-to": ["providers", "plans", "media", "search", "assistant"],
  reference: ["overview", "usage"],
  explanation: ["concepts"],
};

/** Exported for tests: the exact slugs the admin docs outline accepts. */
export const ADMIN_SECTION_IDS = [
  // Tutorial: the first setup, read once in order.
  "quickstart",
  // Overview folds in the system settings and the CLI cheat sheet: all three
  // are "where do I set things up / run things", and as separate pages they
  // were three of the shortest chapters in the outline.
  "overview",
  // Providers, routing, mapping and troubleshooting are one configuration
  // task read in order; the text protocol lives here too.
  "providers",
  "plans",
  // Media carries its protocol and the spec judge: the judge checks the
  // protocol, so splitting them left a one-card page next to a reference.
  "media",
  "search",
  // Quota rules and the usage screen describe the same accounting; they are
  // read together when an operator checks a balance.
  "usage",
  // How to use the assistant, which is a page about the assistant rather than
  // about the gateway. It is separate from the user documentation on purpose:
  // what the assistant can change, and what it cannot, is a question only the
  // person standing behind the relay has.
  "assistant",
  // Explanation: how the modules fit together.
  "concepts",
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

/**
 * Old admin chapter slugs that now live inside a merged chapter, so bookmarks
 * and links from the assistant keep landing on the page that absorbed them.
 */
const LEGACY_ADMIN_DOC_IDS: Readonly<Record<string, AdminDocId>> = {
  settings: "overview",
  ops: "overview",
  faces: "providers",
  routes: "providers",
  mapping: "providers",
  trouble: "providers",
  quota: "usage",
  "spec-check": "media",
};

export function isAdminDocId(value: string): value is AdminDocId {
  return (ADMIN_SECTION_IDS as readonly string[]).includes(value);
}

export function resolveAdminDocId(value: string): AdminDocId | null {
  if (isAdminDocId(value)) return value;
  return LEGACY_ADMIN_DOC_IDS[value] ?? null;
}

/** Every user-doc chapter id, in outline order. */
export const USER_SECTION_ID_LIST: readonly string[] = USER_SECTION_IDS;

/** The i18n key each built-in chapter's label comes from, in outline order. */
const USER_LABEL_KEYS = [
  "docs.nav.start",
  "docs.nav.concepts",
  "docs.nav.search",
  "docs.nav.protocols",
  "docs.nav.realtime",
  "docs.nav.models",
  "docs.nav.credits",
  "docs.nav.media",
  "docs.nav.plans",
  "docs.nav.vectors",
  "docs.nav.catalog",
  // The operator's pages live in the Reference guide and carry their own
  // paging. The id stays in the list so `/docs/parameters` is a real route and
  // the generated index has an id to compare against.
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

export function adminDocSections(t: TFn): DocSection[] {
  return [
    { id: "quickstart", label: t("admin.docs.nav.quickstart") },
    { id: "overview", label: t("admin.docs.nav.overview") },
    { id: "providers", label: t("admin.docs.nav.providers") },
    { id: "plans", label: t("admin.docs.nav.plans") },
    { id: "media", label: t("admin.docs.nav.media") },
    { id: "search", label: t("admin.docs.nav.search") },
    { id: "usage", label: t("admin.docs.nav.usage") },
    { id: "assistant", label: t("admin.docs.nav.assistant") },
    { id: "concepts", label: t("admin.docs.nav.concepts") },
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
  const match = /^\/(admin\/docs|dashboard\/docs|docs)\/([^/]+)\/?$/.exec(pathname);
  if (!match) return true;
  const [, surface, slug] = match;
  return surface === "admin/docs"
    ? resolveAdminDocId(slug) !== null
    : resolveUserDocId(slug) !== null;
}
