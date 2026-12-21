"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Check, ChevronLeft, ChevronRight, Copy, ListTree, X } from "lucide-react";
import { DocsContent } from "@/app/(user)/dashboard/docs/DocsContent";
import { Input } from "@/components/ui/Input";
import { DocsParameters } from "@/app/(user)/dashboard/docs/DocsParameters";
import { INTEGRATION_GUIDE, type DocSection, type GuideId, type ProseUserDocId } from "@/lib/docs/sections";
import { PARAMETERS_SECTION } from "@/lib/docs/custom";
import type { DocGuide } from "@/lib/docs/custom";

/**
 * The reader-facing documentation: two guides, switched from one floating panel.
 *
 * **Why a right-side panel.** The chapters used to be a horizontal row of
 * tabs across the top, which read like a browser's tab strip inside the page
 * and pushed the prose down by a row of chrome on every screen. The outline is
 * now a single floating card on the right — sticky on wide screens, a drawer
 * toggled from a floating button on narrow ones — carrying the guide switch,
 * the chapter/page list and the filter in one place. Switching never navigates:
 * the whole document is loaded once and the panel changes local state.
 *
 * The url tracks both levels, with `replaceState`, so a link to a chapter — or
 * to one page of the parameters guide — is still a link. It just no longer
 * causes a navigation.
 */
export function UserDocsApp({
  guides,
  initial,
  initialPage,
  basePath,
  base,
  openaiBase,
  anthropicBase,
  catalogue,
  /** Each chapter's own question, keyed by chapter id. */
  chapterAnswers,
  guideCountLabel,
  guidePagesLabel,
  prevChapterLabel,
  nextChapterLabel,
  outlineLabel,
  copyPageLabel,
  copiedLabel,
  copyFailedLabel,
  searchLabel,
  searchPlaceholder,
  pageTitle,
  pageDescription,
  pageHint,
  supportContact,
  supportLabel,
}: {
  guides: DocGuide[];
  /** From the route, so a deep link opens the right guide and chapter. */
  initial: string;
  /** Which page of the parameters guide a deep link names. */
  initialPage: string | null;
  basePath: string;
  base: string;
  openaiBase: string;
  anthropicBase: string;
  /**
   * The live model catalogue, when this deployment shows one.
   *
   * A chapter of the integration guide, not a wall above the switch. It was on
   * every route before, which meant the first thing every reader saw was a table
   * of every model — and the first thing they had to scroll past to reach the
   * chapter they came for. It is the answer to "what can I actually call here",
   * and that is a question somebody asks deliberately, not something to put in
   * front of them.
   */
  catalogue?: ReactNode;
  chapterAnswers: Record<string, string>;
  /** What is inside each half, so the switch is two answers and not two words. */
  /**
   * Resolved on the server, and passed as a string. A function here is a
   * request-time 500 on every page that renders this component: it cannot be
   * serialised into a client component's props.
   */
  guideCountLabel: string;
  guidePagesLabel: string;
  /** Fallback text when a chapter has no neighbour on that side. */
  prevChapterLabel: string;
  nextChapterLabel: string;
  outlineLabel: string;
  copyPageLabel: string;
  copiedLabel: string;
  copyFailedLabel: string;
  /** Optional: filter the chapter list. */
  searchLabel?: string;
  searchPlaceholder?: string;
  /** Page heading rendered inside the docs shell, next to the copy action. */
  pageTitle?: string;
  /** Static subtitle; when absent the active chapter's answer is used. */
  pageDescription?: string;
  /** Static hint shown beside the copy action (e.g. the admin overview line). */
  pageHint?: string;
  /** Site support contact, shown once at the bottom of the user docs page. */
  supportContact?: string;
  supportLabel?: string;
}) {
  const integration = guides.find((g) => g.id === INTEGRATION_GUIDE) ?? guides[0];

  // The catalogue tab exists only where there is a catalogue. A public
  // deployment can switch its vendor list off — deliberately, for a private
  // relay — and a tab that opens onto an empty panel is worse than no tab.
  const chapters = useMemo(
    () => integration.chapters.filter((s) => s.id !== "catalog" || catalogue),
    [integration.chapters, catalogue],
  );

  /**
   * Which guide is open, from the url when it says so.
   *
   * A deep link can name a guide this deployment has nothing to show — the
   * parameters guide before anything is written in it. Land on the integration
   * guide rather than on an empty switch.
   */
  const [guide, setGuide] = useState<GuideId>(
    guides.some((g) => g.id === initial) ? (initial as GuideId) : INTEGRATION_GUIDE,
  );
  // A deep link can also name a chapter that is not a real one (the catalogue
  // on a deployment that does not publish it). First real chapter instead.
  const [chapter, setChapter] = useState<string>(
    chapters.some((s) => s.id === initial) ? initial : (chapters[0]?.id ?? "start"),
  );
  const parameters = guides.find((g) => g.id === PARAMETERS_SECTION);
  // A deep link can name a page id that was deleted or renamed. The reader
  // resolves it; an unknown one lands on the first page rather than on nothing.
  const [pageId, setPageId] = useState<string | null>(initialPage);
  const [copied, setCopied] = useState(false);
  const [query, setQuery] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  const visibleChapters = query.trim()
    ? chapters.filter((c) => c.label.toLowerCase().includes(query.trim().toLowerCase()))
    : chapters;
  const bodyRef = useRef<HTMLDivElement | null>(null);

  // Back/forward moves between chapters and pages; the panel has to follow.
  useEffect(() => {
    const sync = () => {
      const parts = window.location.pathname.split("/").filter(Boolean);
      const slug = parts.pop() ?? "";
      const wanted = new URLSearchParams(window.location.search).get("p");
      setGuide((current) =>
        guides.some((g) => g.id === slug) ? (slug as GuideId) : current,
      );
      setChapter((current) => (chapters.some((s) => s.id === slug) ? slug : current));
      setPageId((current) => (wanted ? wanted : current));
    };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [guides, chapters]);

  function toIntegration(id: string) {
    setGuide(integration.id);
    setChapter(id);
    // Shareable, but not a navigation. `pushState` would put every chapter in
    // the history and make the back button walk the document.
    window.history.replaceState(null, "", `${basePath}/${id}`);
    setNavOpen(false);
    bodyRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  function toParameters(id: string) {
    setGuide(PARAMETERS_SECTION);
    setPageId(id);
    // The page travels in the query because the route is one segment deep;
    // `?p=` is what makes a particular page a link rather than a position.
    window.history.replaceState(null, "", `${basePath}/${PARAMETERS_SECTION}?p=${encodeURIComponent(id)}`);
    setNavOpen(false);
    bodyRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  async function copyPage() {
    const body = bodyRef.current;
    if (!body) return;
    try {
      await navigator.clipboard.writeText(body.innerText.trim());
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // eslint-disable-next-line no-alert
      alert(copyFailedLabel);
    }
  }

  const onParameters = guide === PARAMETERS_SECTION && parameters;
  const pages = onParameters ? parameters.pages : [];
  const activePage = pages.find((p) => p.id === pageId) ?? pages[0] ?? null;

  /**
   * Where this chapter sits in the guide, and what it is for.
   *
   * The outline answers "which chapter"; it does not answer "why is this the
   * one I want", and a reader who lands in the wrong chapter has no way to tell
   * from the title alone. The line is the chapter's own question, so
   * recognising the wrong page takes one sentence rather than scrolling to the
   * bottom to find out you are somewhere else.
   */
  const at = chapters.findIndex((s) => s.id === chapter);
  const prevChapter = at > 0 ? chapters[at - 1] : null;
  const nextChapter = at >= 0 && at < chapters.length - 1 ? chapters[at + 1] : null;
  const answer = chapterAnswers[chapter] ?? null;

  const subtitle = pageDescription;
  const hint = pageHint ?? (!onParameters ? answer : null);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-3">
      {pageTitle && (
        <header className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            {pageTitle}
          </h1>
          {subtitle && (
            <p className="mt-0.5 text-sm leading-snug text-muted-foreground">{subtitle}</p>
          )}
        </header>
      )}

      <div className="relative grid gap-4 lg:grid-cols-[minmax(0,1fr)_15.5rem] lg:items-start">
      <div className="min-w-0 space-y-2">
        {/*
          The chapter hint and the copy action sit on one row at the top of the
          content column, so the button lines up with the prose rather than the
          page edge and never leaves an empty strip above the first card.
        */}
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 flex-1 text-xs leading-snug text-muted-foreground">{hint ?? ""}</p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={copyPage}
            className="shrink-0"
          >
            {copied ? (
              <>
                <Check className="mr-1 h-3.5 w-3.5" />
                {copiedLabel}
              </>
            ) : (
              <>
                <Copy className="mr-1 h-3.5 w-3.5" />
                {copyPageLabel}
              </>
            )}
          </Button>
        </div>
        <div ref={bodyRef} role="tabpanel" className="scroll-mt-20 space-y-3">
          {/*
            The catalogue is a chapter, so it is rendered only when its entry is
            open. Passing it as a node rather than reading it here keeps this
            component free of the provider tables, and keeps the catalogue out
            of the copy-this-page text for every other chapter.
          */}
          {onParameters ? (
            <DocsParameters
              pages={pages}
              activeId={activePage?.id ?? null}
              onSelect={toParameters}
            />
          ) : chapters.find((c) => c.id === chapter)?.content ? (
            chapters.find((c) => c.id === chapter)!.content
          ) : chapter === "catalog" ? (
            catalogue ?? null
          ) : (
            <DocsContent
              section={chapter as ProseUserDocId}
              baseUrl={base}
              openaiBase={openaiBase}
              anthropicBase={anthropicBase}
            />
          )}
        </div>

        {/*
          The way on, *below* the prose.
          A reader finishing a chapter is at the bottom of it.
        */}
        {!onParameters && (prevChapter || nextChapter) && (
          <div className="flex items-center justify-between gap-3 border-t pt-3">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!prevChapter}
              onClick={() => prevChapter && toIntegration(prevChapter.id)}
            >
              <ChevronLeft className="mr-1 h-3.5 w-3.5" />
              {prevChapter ? prevChapter.label : prevChapterLabel}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!nextChapter}
              onClick={() => nextChapter && toIntegration(nextChapter.id)}
            >
              {nextChapter ? nextChapter.label : nextChapterLabel}
              <ChevronRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          </div>
        )}
        {supportContact && (
          <p className="border-t border-border pt-3 text-xs text-muted-foreground">
            {supportLabel ? `${supportLabel}: ` : ""}
            {supportContact}
          </p>
        )}
      </div>

      {/*
        The outline: one floating card on the right on wide screens, a drawer
        toggled from the floating button on narrow ones. Everything that
        switches — guide, chapter, page, filter — lives in this one place.
      */}
      <button
        type="button"
        onClick={() => setNavOpen((open) => !open)}
        aria-label={outlineLabel}
        aria-expanded={navOpen}
        className="fixed bottom-5 right-5 z-40 flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-lg lg:hidden"
      >
        {navOpen ? <X className="h-5 w-5" /> : <ListTree className="h-5 w-5" />}
      </button>

      <aside
        aria-label={outlineLabel}
        className={cn(
          "rounded-xl border border-border bg-card p-3 shadow-sm",
          "lg:sticky lg:top-4 lg:z-auto lg:block lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto",
          navOpen
            ? "fixed right-4 top-20 bottom-20 z-50 block w-72 max-w-[calc(100vw-2rem)] overflow-y-auto"
            : "hidden lg:block",
        )}
      >
        <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {outlineLabel}
        </p>

        {guides.length > 1 && (
          <div
            role="tablist"
            aria-label={outlineLabel}
            className="mb-3 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
          >
            {guides.map((g) => {
              const on = g.id === guide;
              return (
                <button
                  key={g.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() =>
                    g.id === INTEGRATION_GUIDE
                      ? toIntegration(chapter)
                      : toParameters(g.pages[0]?.id ?? "")
                  }
                  className={cn(
                    "rounded-md px-2.5 py-1.5 text-left transition-colors",
                    on
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className="block truncate text-xs font-medium">{g.label}</span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {g.id === INTEGRATION_GUIDE ? guideCountLabel : guidePagesLabel}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {searchLabel && chapters.length > 4 && !onParameters && (
          <div className="mb-3">
            <Input
              label={searchLabel}
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        )}

        {onParameters ? (
          <nav className="space-y-1">
            {pages.map((p, i) => {
              const on = p.id === activePage?.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => toParameters(p.id)}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "block w-full truncate rounded-md px-2.5 py-1.5 text-left text-sm transition-colors",
                    on
                      ? "bg-primary/10 font-medium text-primary"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                  title={p.title}
                >
                  {i + 1}. {p.title}
                </button>
              );
            })}
          </nav>
        ) : (
          <nav className="space-y-1">
            {visibleChapters.map((s) => {
              const on = s.id === chapter;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => toIntegration(s.id)}
                  className={cn(
                    "block w-full truncate rounded-md px-2.5 py-1.5 text-left text-sm transition-colors",
                    on
                      ? "bg-primary/10 font-medium text-primary"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {s.label}
                </button>
              );
            })}
          </nav>
        )}

      </aside>
      </div>
    </div>
  );
}

/** The chapter list a caller still passes around, for the outline it renders. */
export type { DocSection };
