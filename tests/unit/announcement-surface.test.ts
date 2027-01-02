/**
 * tests/unit/announcement-surface.test.ts
 *
 * The announcements feature has four surfaces and they must not drift apart:
 *
 *   - the strip at the top of every signed-in page (one notice),
 *   - the centre that lists all of them (`/dashboard/announcements`),
 *   - the admin page that publishes them,
 *   - the public docs page an anonymous visitor reads.
 *
 * These are source-level guards, in the same style as the other shell tests:
 * the thing worth pinning is an arrangement (mount-then-reveal, live-only tint,
 * one source of truth for the level colours) rather than a rendered string.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { DICTS } from "@/lib/i18n/dict";
import { ANNOUNCEMENT_LEVELS } from "@/lib/announcements/types";

const SRC = join(process.cwd(), "src");
const read = (...parts: string[]) => readFileSync(join(SRC, ...parts), "utf-8");

const BANNER = read("components", "announcements", "AnnouncementBanner.tsx");
const LEVEL = read("components", "announcements", "level.tsx");
const MARKDOWN = read("components", "announcements", "AnnouncementMarkdown.tsx");
const SHELL = read("components", "layouts", "AuthenticatedLayout.tsx");
const NAV = read("lib", "navigation.ts");
const READER_PAGE = read("app", "(user)", "dashboard", "announcements", "page.tsx");
const DETAIL_PAGE = read("app", "(user)", "dashboard", "announcements", "[id]", "page.tsx");
const DETAIL_NOT_FOUND = read(
  "app",
  "(user)",
  "dashboard",
  "announcements",
  "[id]",
  "not-found.tsx",
);
const ADMIN_PAGE = read("app", "(admin)", "admin", "announcements", "page.tsx");
const ADMIN_FORM = read("app", "(admin)", "admin", "announcements", "AnnouncementForm.tsx");
const ADMIN_ACTIONS = read("app", "(admin)", "admin", "announcements", "AnnouncementActions.tsx");
const CREATE_BUTTON = read("app", "(admin)", "admin", "announcements", "CreateAnnouncementButton.tsx");
const CATALOG = read("components", "docs", "ModelCatalog.tsx");
const PUBLIC_FRAME = read("components", "docs", "PublicDocsFrame.tsx");
const USER_DOCS = read("app", "(user)", "dashboard", "docs", "UserDocsScreen.tsx");
const PROTOCOL_REFERENCE = read("components", "docs", "ProtocolReference.tsx");
const DOCS_PARAMETERS = read("app", "(user)", "dashboard", "docs", "DocsParameters.tsx");

const DICT_ZH = DICTS["zh-CN"];
const DICT_EN = DICTS.en;

const LOCALES = ["zh-CN", "en"] as const;

describe("the announcement strip carries one notice, not a feed", () => {
  it("is a client component", () => {
    // It reads localStorage, which the server cannot do.
    expect(BANNER.startsWith('"use client"')).toBe(true);
  });

  it("is revealed after mount, never during render", () => {
    // Rendering it first and hiding it on hydration flashes a notice the reader
    // closed a week ago. The guard has to be a state flag set in an effect.
    expect(BANNER).toContain("useState(false)");
    expect(BANNER).toMatch(/useEffect\(\(\) => \{[\s\S]*?setMounted\(true\)/);
    expect(BANNER).toContain("if (!mounted) return null;");
  });

  it("shows only the first notice and links to the rest", () => {
    expect(BANNER).toContain("visible[0]");
    // The centre's address comes from one shared constant, not a literal
    // repeated per surface — a renamed route then breaks one file, not five.
    expect(BANNER).toContain("href={ANNOUNCEMENTS_HREF}");
    expect(BANNER).toContain("visible.length - 1");
    expect(BANNER).toContain('t("announcements.moreCount"');
  });

  it("opens the notice itself, and shows enough of it to be worth opening", () => {
    // A title alone said that something had happened but not what, and a strip
    // with no link made the full text unreachable. Both facts are the feature.
    expect(BANNER).toContain("href={announcementHref(current.id)}");
    expect(BANNER).toContain("announcementExcerpt(current.body)");
    // One line: the strip must not grow with the notice.
    expect(BANNER).toContain("truncate");
  });

  it("keeps the controls out of the link", () => {
    // `<button>` inside `<a>` is invalid, and the dismissal needs to be its own
    // target for a screen reader. The link wraps the text, nothing else.
    const linkEnd = BANNER.indexOf("</Link>");
    const dismissAt = BANNER.indexOf("onClick={() => dismiss(current.id)}");
    expect(dismissAt).toBeGreaterThan(linkEnd);
    // The count link is a sibling of the notice link, not nested in it.
    expect(BANNER.indexOf("announcements.moreCount")).toBeGreaterThan(linkEnd);
  });

  it("remembers a dismissal before it re-renders", () => {
    expect(BANNER).toContain("readDismissedIds()");
    expect(BANNER).toContain("writeDismissedIds(next)");
    // Write first: a reload in the same breath still remembers.
    const writeAt = BANNER.indexOf("writeDismissedIds(next)");
    const stateAt = BANNER.indexOf("setDismissed(next)");
    expect(writeAt).toBeGreaterThan(-1);
    expect(writeAt).toBeLessThan(stateAt);
  });

  it("labels the close button for a screen reader", () => {
    expect(BANNER).toContain('aria-label={t("announcements.bannerDismiss")}');
  });

  it("takes its colours from the shared level map, not from its own copy", () => {
    // The level reaches the strip as a foreground colour on the mark. It must
    // not also arrive as a wash: that painted the padding, the 「还有 N 条」 link
    // and the close button in an alarm colour, turning a strip of window chrome
    // into a coloured band pinned above every page.
    expect(BANNER).toContain("noticeTextClass(current.level)");
    expect(BANNER).toContain("LevelIcon");
    expect(BANNER).not.toContain("noticeToneClass");
    // No bare colour literal: a second spelling is how `danger` ends up red on
    // one surface and grey on the next.
    expect(BANNER).not.toMatch(/bg-(red|green|yellow|blue)-\d/);
  });

  it("is a card floating on the page, not a band under the header", () => {
    // The floating-panel geometry, on purpose: `rounded-lg` + one hairline +
    // the one shadow the app allows a lifted surface. The strip used to be
    // `bg-muted/40` closed by a `border-b`, which read as the header's own
    // bottom edge — a notice is temporary content, not window chrome, so it
    // looks like a sheet of paper laid on the page.
    expect(BANNER).toContain("rounded-lg border border-border bg-card");
    expect(BANNER).toContain("shadow-float");
    // No tinted band: the four level washes belong to the notices themselves.
    for (const level of ["info", "success", "warning", "destructive"]) {
      expect(BANNER).not.toContain(`bg-${level}/10`);
    }
  });

  it("brings its own gutters, aligned with the page column", () => {
    // The card is inset by the same numbers `main` pads with, and capped at the
    // same `max-w-7xl` as `SectionPageLayout`, so its edges line up with the
    // cards below it instead of running past them on a wide screen.
    expect(BANNER).toContain("px-4 pb-4 sm:px-6 sm:pb-6 lg:px-8 lg:pb-8");
    expect(BANNER).toContain("mx-auto flex w-full max-w-7xl");
    // In the flow, not pinned: a sticky card would be a second bar under the
    // narrow-screen header and would cover the first line of every page. The
    // comments above say "sticky" in prose, so match the class, not the word.
    expect(BANNER).not.toMatch(/className="[^"]*\b(?:sticky|fixed)\b/);
  });
});

describe("the notice body is rendered, not escaped into prose", () => {
  it("goes through the house markdown renderer", () => {
    // `markdownToHtml` escapes before it emits, so an operator's prose cannot
    // become markup; the component exists so the banner, the reader page and
    // the docs page cannot each invent their own treatment.
    expect(MARKDOWN).toContain("markdownToHtml(body, { breaks: true })");
    expect(MARKDOWN).toContain("prose prose-sm max-w-none text-foreground dark:prose-invert");
    expect(MARKDOWN).toContain("dangerouslySetInnerHTML");
  });

  it("keeps the operator's line breaks, because the form said it would", () => {
    // `admin.announcements.bodyHint` tells the operator "line breaks are kept".
    // They were not: a single newline is a CommonMark soft break, and the three
    // lines of a maintenance notice arrived as one sentence with spaces where
    // the line breaks had been. Either the promise or the behaviour had to go;
    // the promise is in the UI, so the behaviour is what changed — and only
    // here, because the protocol pages are hard-wrapped and must keep joining.
    expect(MARKDOWN).toContain("{ breaks: true }");
    expect(DICT_ZH["admin.announcements.bodyHint"]).toContain("换行");
    expect(DICT_EN["admin.announcements.bodyHint"]).toContain("line breaks");
  });

  it("and the hard-wrapped protocol pages do not", () => {
    // The other callers pass no options: their sources are wrapped at 80
    // columns, so a kept newline would break every sentence mid-clause.
    expect(PROTOCOL_REFERENCE).toContain("markdownToHtml(source)");
    expect(DOCS_PARAMETERS).toContain("markdownToHtml(body)");
  });

  it("stays usable from a server component", () => {
    // No state, so no `"use client"` — the anonymous docs page imports it too.
    expect(MARKDOWN.startsWith('"use client"')).toBe(false);
    expect(LEVEL.startsWith('"use client"')).toBe(false);
  });
});

describe("the level's look lives in exactly one place", () => {
  it("covers every level in both the tone and the icon map", () => {
    for (const level of ANNOUNCEMENT_LEVELS) {
      expect(LEVEL).toContain(`${level}: "`);
    }
    expect(LEVEL).toContain("Record<AnnouncementLevel, Tone>");
    expect(LEVEL).toContain("Record<AnnouncementLevel, LucideIcon>");
  });

  it("is what the banner, the reader page, the admin table and the docs block all use", () => {
    expect(BANNER).toContain('from "./level"');
    expect(READER_PAGE).toContain('from "@/components/announcements/level"');
    expect(ADMIN_PAGE).toContain("LevelBadge");
    expect(CATALOG).toContain('from "@/components/announcements/level"');
  });

  it("keeps the hairline for the card and the borderless wash for a region", () => {
    // Two treatments, on purpose: a notice that *is* a panel gets the hairline
    // plus the wash; a notice that is merely a region of an existing panel gets
    // the wash alone, so the page never draws a box inside a box.
    for (const level of ANNOUNCEMENT_LEVELS) {
      expect(LEVEL).toContain(`border-${level === "danger" ? "destructive" : level}/30 bg-`);
      expect(LEVEL).toContain(`  ${level}: "bg-`);
    }
    expect(LEVEL).toContain("export function noticeSurfaceClass");
    // One weight of hairline across all four levels — `warning` used to be /40,
    // which made one level's rule heavier than the other three for no reason a
    // reader could see.
    expect(LEVEL).toContain("border-warning/30");
    expect(LEVEL).not.toContain("border-warning/40");
  });
});

describe("the shell puts the strip in the right place", () => {
  it("sits in the content column below the work, never taking the first screen", () => {
    const column = SHELL.indexOf("flex min-w-0 min-h-0 flex-1 flex-col");
    const header = SHELL.indexOf("<header", column);
    const main = SHELL.indexOf("<main", column);
    const mainClose = SHELL.indexOf("</main>", main);
    const banner = SHELL.indexOf("<AnnouncementBanner", main);
    expect(column).toBeGreaterThan(-1);
    expect(header).toBeGreaterThan(column);
    expect(header).toBeLessThan(main);
    expect(mainClose).toBeGreaterThan(main);
    expect(banner).toBeGreaterThan(mainClose);
    // The top bar no longer carries a Megaphone indicator; the sidebar and content banner carry reachability.
    expect(SHELL).not.toContain("Megaphone");
    expect(SHELL).toContain("const sidebarSections = sectionsForSpace(space);");
    expect(SHELL).toContain("{sidebarNav}");
    expect(SHELL).toContain("<AnnouncementBanner announcements={announcements} />");
    expect(SHELL).toContain("announcements.length > 0 && !immersive");
    expect(NAV).toContain("/admin/announcements");
    expect(NAV).toContain("/dashboard/announcements");
  });

  it("is skipped on the assistant, whose height is exact", () => {
    // The chat computes "viewport minus app header" and pins its composer to
    // that bottom edge; a strip above it would push the composer under the fold.
    expect(SHELL).toContain("const immersive = EDGE_TO_EDGE_ROUTES.has(pathname);");
    expect(SHELL).toContain("{announcements.length > 0 && !immersive && (");
    expect(SHELL).toContain("announcements.length > 0");
  });

  it("renders nothing when there is no notice", () => {
    expect(SHELL).toContain("announcements = []");
  });
});

describe("the notice centre is a reader's history", () => {
  it("is gated and always fresh", () => {
    expect(READER_PAGE).toContain('export const dynamic = "force-dynamic"');
    expect(READER_PAGE).toContain("getCurrentUser()");
    expect(READER_PAGE).toContain('redirect("/login")');
  });

  it("takes one clock reading for the whole page", () => {
    // Two rows whose windows touch must not disagree because a millisecond
    // passed between two `new Date()` calls.
    expect(READER_PAGE).toContain("const now = new Date();");
    expect(READER_PAGE.match(/new Date\(\)/g)).toHaveLength(1);
  });

  it("lists only what was published, not drafts or withdrawn rows", () => {
    // `listPublishedAnnouncements` owns that rule; the page must not re-filter.
    expect(READER_PAGE).toContain("listPublishedAnnouncements(now)");
    expect(READER_PAGE).not.toContain("listAnnouncements(");
  });

  it("labels the live or ended state in text, never by colour alone", () => {
    expect(READER_PAGE).toContain('announcementState(announcement, now) === "live"');
    expect(READER_PAGE).toContain('t("admin.announcements.state.live")');
    expect(READER_PAGE).toContain('t("announcements.ended")');
    expect(READER_PAGE).not.toMatch(/bg-(red|green|yellow|blue)-\d/);
  });

  it("draws the level once per row, not twice", () => {
    // `LevelChip` is the mark plus the word; a bare `LevelIcon` beside it put two
    // warning triangles in one row.
    expect(READER_PAGE).toContain("<LevelChip");
    expect(READER_PAGE).not.toContain("<LevelIcon");
  });

  it("says when it was posted, and until when when it is still live", () => {
    expect(READER_PAGE).toContain('t("announcements.posted"');
    expect(READER_PAGE).toContain('t("announcements.until"');
    expect(READER_PAGE).toContain("live && announcement.endsAt");
  });

  it("has an empty state rather than an empty page", () => {
    expect(READER_PAGE).toContain("<EmptyState");
    expect(READER_PAGE).toContain('t("announcements.empty")');
  });

  it("uses compact divided rows that hold their shape at 320 and 390px", () => {
    expect(READER_PAGE).toContain("divide-y divide-border");
    expect(READER_PAGE).toMatch(/flex min-w-0 flex-col[^\n]*sm:flex-row/);
    expect(READER_PAGE).toContain("flex-wrap");
    expect(READER_PAGE).toContain("min-w-0 break-words");
    expect(READER_PAGE).not.toContain("<Card");
    // The reader list is an index, not a second rendering of every body.
    expect(READER_PAGE).not.toContain("<AnnouncementMarkdown");
  });

  it("does not import the database from a page the client never sees anyway", () => {
    // Cheap insurance: the reader page is a server component, so `node:sqlite`
    // here is fine — but the *components* it imports must stay client-safe.
    expect(READER_PAGE).not.toContain('"use client"');
  });
});

describe("the notice has a page of its own", () => {
  it("renders the body in full, which is the reason the route exists", () => {
    // The strip is one line; a notice with steps, a table or a key list is
    // unreadable there. This page must not truncate, fold or summarise.
    expect(DETAIL_PAGE).toContain("<AnnouncementMarkdown");
    expect(DETAIL_PAGE).toContain("body={announcement.body}");
    expect(DETAIL_PAGE).not.toContain("announcementExcerpt");
  });

  it("is a reader's page, not the admin's read", () => {
    // `getAnnouncementById` returns drafts and withdrawn rows; a guessed id
    // must not become a link to a notice nobody published.
    expect(DETAIL_PAGE).toContain("getPublishedAnnouncement(id, now)");
    expect(DETAIL_PAGE).not.toContain("getAnnouncementById");
  });

  it("says a notice is gone rather than quietly showing the list", () => {
    // A stale link that lands on the centre leaves the reader wondering whether
    // they clicked the right thing.
    expect(DETAIL_PAGE).toContain("notFound()");
    expect(DETAIL_PAGE).not.toContain("redirect(ANNOUNCEMENTS_HREF)");
  });

  it("is gated and always fresh, like the centre", () => {
    expect(DETAIL_PAGE).toContain('export const dynamic = "force-dynamic"');
    expect(DETAIL_PAGE).toContain("getCurrentUser()");
    expect(DETAIL_PAGE).toContain('redirect("/login")');
  });

  it("takes one clock reading, so the wash and the badge cannot disagree", () => {
    expect(DETAIL_PAGE).toContain("const now = new Date();");
    // Assignment rather than the bare call: the comment above the read explains
    // the rule and mentions `new Date()` itself, and prose is not a clock read.
    expect(DETAIL_PAGE.match(/= new Date\(\)/g)).toHaveLength(1);
  });

  it("says how to get back to the rest", () => {
    expect(DETAIL_PAGE).toContain("ANNOUNCEMENTS_HREF");
    expect(DETAIL_PAGE).toContain('t("announcements.back")');
    // One back affordance beside the title replaces the old top-and-bottom pair.
    expect(DETAIL_PAGE.match(/href=\{ANNOUNCEMENTS_HREF\}/g)).toHaveLength(1);
    expect(DETAIL_PAGE.match(/t\("announcements\.back"\)/g)).toHaveLength(1);
    expect(DETAIL_PAGE).not.toContain("SectionPageLayout.Breadcrumb");
  });

  it("puts title, metadata and body in that order without a card frame", () => {
    const titleAt = DETAIL_PAGE.indexOf("<SectionPageLayout.Title");
    const metaAt = DETAIL_PAGE.indexOf('t("announcements.posted"');
    const bodyAt = DETAIL_PAGE.indexOf("<AnnouncementMarkdown");
    expect(titleAt).toBeGreaterThan(-1);
    expect(metaAt).toBeGreaterThan(titleAt);
    expect(bodyAt).toBeGreaterThan(metaAt);
    expect(DETAIL_PAGE).not.toContain("<Card");
    expect(DETAIL_PAGE).toContain("<LevelChip");
    expect(DETAIL_PAGE).not.toContain("<LevelIcon");
    expect(DETAIL_PAGE).not.toContain('t("announcements.detail.description")');
  });

  it("keeps long bodies readable at 320 and 390px without truncation", () => {
    expect(DETAIL_PAGE).toContain("min-w-0");
    expect(DETAIL_PAGE).toContain("flex-wrap");
    expect(DETAIL_PAGE).toContain("break-words");
    expect(DETAIL_PAGE).toContain("[&_pre]:overflow-x-auto");
    expect(DETAIL_PAGE).not.toContain("truncate");
    expect(DETAIL_PAGE).not.toContain("line-clamp");
  });

  it("has a 404 of its own, in words the reader can act on", () => {
    // `notFound()` alone falls through to Next's built-in English "This page
    // could not be found" — and this segment streams (dashboard/loading.tsx),
    // so the status line is already a 200 by then. The body is the contract.
    expect(DETAIL_NOT_FOUND).toContain('t("announcements.notFound")');
    expect(DETAIL_NOT_FOUND).toContain('t("announcements.notFound.description")');
    expect(DETAIL_NOT_FOUND).toContain("ANNOUNCEMENTS_HREF");
  });

  it("scopes that 404 to this segment rather than the whole dashboard", () => {
    // A house-wide boundary would change the 404 story of every other page,
    // which this feature has no business touching.
    expect(DETAIL_NOT_FOUND).not.toContain('"use client"');
  });
});

describe("the centre links into each notice", () => {
  it("gives every row a way to its own page", () => {
    // The row itself is not a link: wrapping it would make selecting its title
    // open the notice instead of letting the reader copy what they need.
    expect(READER_PAGE).toContain("announcementHref(announcement.id)");
    expect(READER_PAGE).toContain('t("announcements.read")');
  });
});

describe("the admin page publishes, it does not merely list", () => {
  it("shows every row, including the ones readers cannot see", () => {
    // A notice that has not started and one that was never written look
    // identical from a reader's side; filtering this page to "live" would hide
    // exactly the rows worth checking.
    expect(ADMIN_PAGE).toContain("listAnnouncements()");
    expect(ADMIN_PAGE).not.toContain("listPublishedAnnouncements");
  });

  it("names the derived state instead of storing one", () => {
    expect(ADMIN_PAGE).toMatch(/announcementState\(announcement, now\)/);
    expect(ADMIN_PAGE).toContain("admin.announcements.state.");
  });

  it("is admin-only and always fresh", () => {
    expect(ADMIN_PAGE).toContain('export const dynamic = "force-dynamic"');
    expect(ADMIN_PAGE).toContain('redirect("/dashboard")');
  });

  it("uses compact divided rows with state, date and actions in reach", () => {
    expect(ADMIN_PAGE).toContain("divide-y divide-border");
    expect(ADMIN_PAGE).toMatch(/flex min-w-0 flex-col[^\n]*sm:flex-row/);
    expect(ADMIN_PAGE).toContain("flex-wrap");
    expect(ADMIN_PAGE).toContain("min-w-0 break-words");
    expect(ADMIN_PAGE).not.toContain("<Table");
    expect(ADMIN_PAGE).not.toContain("sticky right-0");
    expect(ADMIN_PAGE).not.toContain("<AnnouncementMarkdown");

    const row = ADMIN_PAGE.slice(
      ADMIN_PAGE.indexOf("<article"),
      ADMIN_PAGE.indexOf("</article>"),
    );
    expect(row).toContain("<LevelBadge");
    expect(row).toContain("STATE_TONE[state]");
    expect(row).toContain("formatDate");
    expect(row).toContain("<AnnouncementActions");
  });

  it("keeps a compact empty state with the create action already in the header", () => {
    expect(ADMIN_PAGE).toContain("<EmptyState");
    expect(ADMIN_PAGE).toContain('t("admin.announcements.empty")');
    expect(ADMIN_PAGE).not.toContain('t("admin.announcements.empty.description")');
    expect(ADMIN_PAGE).toContain("<CreateAnnouncementButton />");
  });
});

describe("the admin editor and row actions keep their contract", () => {
  it("keeps every create/update field and both API paths", () => {
    for (const token of [
      "title",
      "body",
      "level",
      "pinned",
      "enabled",
      "startsAt",
      "endsAt",
      "adminApi.announcements.create",
      "adminApi.announcements.update",
      "fieldErrors",
      "FormStatus",
    ]) {
      expect(ADMIN_FORM, `editor lost ${token}`).toContain(token);
    }
    expect(ADMIN_FORM).toContain("<Textarea");
    expect(ADMIN_FORM).toContain("<Select");
    expect(ADMIN_FORM).toContain('type="datetime-local"');
    expect(ADMIN_FORM).toContain("<SwitchField");
  });

  it("reuses one form for create and edit with one modal title", () => {
    expect(ADMIN_ACTIONS).toContain("<AnnouncementForm");
    expect(ADMIN_ACTIONS).toContain("announcement={announcement}");
    expect(CREATE_BUTTON).toContain("<AnnouncementForm");
    expect((ADMIN_ACTIONS.match(/<ModalTitle>/g) ?? []).length).toBe(1);
    expect((CREATE_BUTTON.match(/<ModalTitle>/g) ?? []).length).toBe(1);
    expect(ADMIN_FORM).not.toMatch(/<h[1-3][ >]/);
  });

  it("keeps delete confirmation and labelled row actions", () => {
    expect(ADMIN_ACTIONS).toContain("<ConfirmDialog");
    expect(ADMIN_ACTIONS).toContain('t("admin.announcements.confirmDelete"');
    expect(ADMIN_ACTIONS).toContain('aria-label={t("common.edit")}');
    expect(ADMIN_ACTIONS).toContain('aria-label={t("common.delete")}');
    expect(ADMIN_ACTIONS).not.toContain("window.confirm");
  });
});

describe("the public docs page shows the newest active notice", () => {
  it("fetches it where there is no shell to carry a banner", () => {
    expect(PUBLIC_FRAME).toContain("listActiveAnnouncements()");
    expect(PUBLIC_FRAME).toContain("toPublicAnnouncement(active[0])");
    expect(CATALOG).toContain("{announcement && (");
  });

  it("does not repeat it for a signed-in reader, who already has the strip", () => {
    expect(USER_DOCS).not.toContain("announcement");
  });

  it("washes the region instead of framing it in a second border", () => {
    // The block sits inside the panel that also carries the site's name, so it
    // takes the borderless wash — a `rounded-md border` here drew a box inside a
    // box, in a third radius.
    expect(CATALOG).toContain("noticeSurfaceClass(announcement.level)");
    expect(CATALOG).not.toContain("noticeToneClass");
    // One level mark: the chip's. A bare icon beside it drew the same fact twice.
    expect(CATALOG).toContain("<LevelChip");
    expect(CATALOG).not.toContain("<LevelIcon");
  });
});

describe("the retirement of settings.announcement is complete", () => {
  it("leaves no key behind in either locale", () => {
    for (const key of ["admin.docsSettings.announcement"]) {
      for (const locale of LOCALES) {
        expect(key in DICTS[locale], `${locale} still has ${key}`).toBe(false);
      }
    }
  });

  it("drops the page subtitle that said where a notice appears", () => {
    // The list page shows every row with its state badge, so the subtitle that
    // explained which states are visible only here was restating the table.
    for (const locale of LOCALES) {
      expect("admin.announcements.description" in DICTS[locale], `${locale} still has it`).toBe(
        false,
      );
    }
  });

  it("leaves no per-level admin labels: the words are shared with readers", () => {
    // One vocabulary for the banner, the table, the form and the docs page —
    // a second set under `admin.announcements.level.*` is how the admin table
    // starts calling a level something the reader never sees.
    for (const level of ANNOUNCEMENT_LEVELS) {
      expect(`admin.announcements.level.${level}` in DICTS.en).toBe(false);
      expect(`admin.announcements.level.${level}` in DICTS["zh-CN"]).toBe(false);
    }
  });
});

describe("the announcement words exist in both locales", () => {
  const KEYS = [
    "announcements.title",
    "announcements.empty",
    "announcements.bannerDismiss",
    "announcements.pinnedBadge",
    "announcements.until",
    "announcements.posted",
    "announcements.ended",
    "announcements.moreCount",
    "announcements.read",
    "announcements.back",
    "announcements.notFound",
    "announcements.notFound.description",
    "announcements.detail.description",
    "nav.announcements",
    "admin.announcements.title",
    "admin.announcements.new",
    "admin.announcements.edit",
    "admin.announcements.empty",
    "admin.announcements.empty.description",
    "admin.announcements.titleLabel",
    "admin.announcements.body",
    "admin.announcements.bodyHint",
    "admin.announcements.level",
    "admin.announcements.levelHint",
    "admin.announcements.startsAt",
    "admin.announcements.endsAt",
    "admin.announcements.windowHint",
    "admin.announcements.pinned",
    "admin.announcements.pinnedHint",
    "admin.announcements.enabled",
    "admin.announcements.enable",
    "admin.announcements.disable",
    "admin.announcements.confirmDelete",
    "admin.announcements.saved",
    "admin.announcements.table.state",
    "admin.announcements.table.window",
    "admin.announcements.noWindow",
  ];

  it("defines every key in zh-CN and en", () => {
    for (const key of KEYS) {
      expect(DICTS["zh-CN"][key], `zh-CN is missing ${key}`).toBeTruthy();
      expect(DICTS.en[key], `en is missing ${key}`).toBeTruthy();
    }
  });

  it("defines the four level words readers see", () => {
    for (const level of ANNOUNCEMENT_LEVELS) {
      const key = `announcements.level.${level}`;
      expect(DICTS["zh-CN"][key], `zh-CN is missing ${key}`).toBeTruthy();
      expect(DICTS.en[key], `en is missing ${key}`).toBeTruthy();
    }
  });

  it("defines the four derived states the admin table prints", () => {
    for (const state of ["live", "scheduled", "expired", "off"]) {
      const key = `admin.announcements.state.${state}`;
      expect(DICTS["zh-CN"][key], `zh-CN is missing ${key}`).toBeTruthy();
      expect(DICTS.en[key], `en is missing ${key}`).toBeTruthy();
    }
  });

  it("keeps the placeholders the interpolation actually receives", () => {
    // `translate` only substitutes named braces; a key that lost its `{date}`
    // drops the fact it was carrying, and nothing else would notice.
    for (const locale of LOCALES) {
      expect(DICTS[locale]["announcements.posted"]).toContain("{date}");
      expect(DICTS[locale]["announcements.until"]).toContain("{date}");
      expect(DICTS[locale]["announcements.moreCount"]).toContain("{count}");
      expect(DICTS[locale]["admin.announcements.confirmDelete"]).toContain("{title}");
    }
  });
});
