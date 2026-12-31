"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Check, ChevronLeft, ChevronRight, Copy, ListTree, X } from "lucide-react";
import { DocsContent } from "@/app/(user)/dashboard/docs/DocsContent";
import { Input } from "@/components/ui/Input";
import { DocsParameters } from "@/app/(user)/dashboard/docs/DocsParameters";
import { useT } from "@/components/i18n/I18nProvider";
import { DocsModeProvider } from "./DocsModeContext";
import { CopyFeedback } from "./CopyFeedback";
import { useCopyFeedback } from "./use-copy-feedback";
import type { DocSection, GuideId, ProseUserDocId } from "@/lib/docs/sections";
import { PARAMETERS_SECTION } from "@/lib/docs/custom";
import type { DocGuide } from "@/lib/docs/custom";
import {
  DOCS_MODE_DEFAULT,
  DOCS_MODE_STORAGE_KEY,
  isDocsMode,
  type DocsMode,
} from "@/lib/docs/mode";

/**
 * The reader-facing documentation, split into a usage guide and a reference
 * (including the operator's parameter pages). One floating outline carries the
 * switch, the chapter list and the filter; switching does not navigate.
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
  parametersLabel,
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
  supportContact,
  supportLabel,
}: {
  guides: DocGuide[];
  /** From the route, so a deep link opens the right chapter. */
  initial: string;
  /** Which page of the parameter reference a deep link names. */
  initialPage: string | null;
  basePath: string;
  base: string;
  openaiBase: string;
  anthropicBase: string;
  /** The live model catalogue, when this deployment shows one. */
  catalogue?: ReactNode;
  /** Heading for the operator's pages inside the Reference guide. */
  parametersLabel?: string;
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
  /** Page heading rendered inside the docs shell. */
  pageTitle?: string;
  /** Static subtitle under the page heading. */
  pageDescription?: string;
  /** Site support contact, shown once at the bottom of the user docs page. */
  supportContact?: string;
  supportLabel?: string;
}) {
  const findGuideForChapter = (id: string): GuideId =>
    guides.find((g) => g.chapters.some((c) => c.id === id))?.id ?? guides[0].id;
  const t = useT();

  const [guide, setGuide] = useState<GuideId>(() => {
    if (initial === PARAMETERS_SECTION) return findGuideForChapter("protocols");
    return findGuideForChapter(initial);
  });
  const [chapter, setChapter] = useState<string>(() => {
    if (initial === PARAMETERS_SECTION) return PARAMETERS_SECTION;
    return guides.some((g) => g.chapters.some((c) => c.id === initial))
      ? initial
      : (guides[0]?.chapters[0]?.id ?? "start");
  });
  const [pageId, setPageId] = useState<string | null>(initialPage);
  const { status: copyStatus, copy, reset: resetCopy } = useCopyFeedback();
  const copied = copyStatus === "copied";
  const copyFailed = copyStatus === "failed";
  const [query, setQuery] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  const [mode, setMode] = useState<DocsMode>(DOCS_MODE_DEFAULT);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const currentGuide = guides.find((g) => g.id === guide) ?? guides[0];
  const chapters = useMemo(
    () => currentGuide.chapters.filter((s) => s.id !== "catalog" || catalogue),
    [currentGuide.chapters, catalogue],
  );
  const pages = currentGuide.pages;
  const onParameters = chapter === PARAMETERS_SECTION && pages.length > 0;
  const activeChapter = chapters.find((c) => c.id === chapter);
  const activePage = pages.find((p) => p.id === pageId) ?? pages[0] ?? null;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(DOCS_MODE_STORAGE_KEY);
      if (isDocsMode(saved)) setMode(saved);
    } catch {
      // Storage unavailable: keep the concise default for this view.
    }
  }, []);

  function chooseMode(next: DocsMode) {
    setMode(next);
    try {
      window.localStorage.setItem(DOCS_MODE_STORAGE_KEY, next);
    } catch {
      // The in-memory choice still applies to the current page view.
    }
  }
  const visibleChapters = query.trim()
    ? chapters.filter((c) => c.label.toLowerCase().includes(query.trim().toLowerCase()))
    : chapters;

  useEffect(() => {
    const sync = () => {
      const parts = window.location.pathname.split("/").filter(Boolean);
      const slug = parts.pop() ?? "";
      const wanted = new URLSearchParams(window.location.search).get("p");
      if (slug === PARAMETERS_SECTION) {
        const ref = guides.find((g) => g.pages.length > 0) ?? guides[0];
        setGuide(ref.id);
        setChapter(PARAMETERS_SECTION);
        setPageId(wanted);
        return;
      }
      const owner = guides.find((g) => g.chapters.some((c) => c.id === slug));
      if (owner) {
        setGuide(owner.id);
        setChapter(slug);
      }
    };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [guides]);

  function toIntegration(id: string) {
    const owner = guides.find((g) => g.chapters.some((c) => c.id === id));
    if (owner) setGuide(owner.id);
    setChapter(id);
    window.history.replaceState(null, "", `${basePath}/${id}`);
    setNavOpen(false);
    bodyRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  function toParameters(id: string) {
    const ref = guides.find((g) => g.pages.length > 0) ?? guides[0];
    setGuide(ref.id);
    setChapter(PARAMETERS_SECTION);
    setPageId(id);
    window.history.replaceState(null, "", `${basePath}/${PARAMETERS_SECTION}?p=${encodeURIComponent(id)}`);
    setNavOpen(false);
    bodyRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  function toGuide(target: DocGuide) {
    const first = target.chapters.find((c) => c.id !== "catalog" || catalogue) ?? target.chapters[0];
    if (!first) return;
    setGuide(target.id);
    setChapter(first.id);
    window.history.replaceState(null, "", `${basePath}/${first.id}`);
    setNavOpen(false);
    bodyRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  async function copyPage() {
    const body = bodyRef.current;
    if (!body) return;
    await copy(body.innerText.trim());
  }

  useEffect(() => {
    resetCopy();
  }, [guide, chapter, pageId, mode, resetCopy]);

  const chapterIndex = onParameters ? -1 : chapters.findIndex((s) => s.id === chapter);
  const prevChapter = chapterIndex > 0 ? chapters[chapterIndex - 1] : null;
  const nextChapter =
    chapterIndex >= 0 && chapterIndex < chapters.length - 1 ? chapters[chapterIndex + 1] : null;

  return (
    <DocsModeProvider value={mode}>
      <div className="mx-auto flex w-full min-w-0 max-w-7xl flex-col gap-3">
      {pageTitle && (
        <header className="min-w-0">
          <h1 className="text-2xl font-medium tracking-tight text-foreground sm:text-3xl">
            {pageTitle}
          </h1>
          {pageDescription && (
            <p className="mt-0.5 text-sm leading-snug text-muted-foreground">{pageDescription}</p>
          )}
        </header>
      )}

      <div className="relative grid gap-6 lg:grid-cols-[15.5rem_minmax(0,1fr)] lg:items-start">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <div
              role="group"
              aria-label={t("docs.mode.label")}
              className="inline-flex rounded border border-border bg-card p-0.5"
            >
              {(["concise", "full"] as const).map((value) => {
                const on = mode === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={on}
                    onClick={() => chooseMode(value)}
                    className={cn(
                      "inline-flex min-h-10 cursor-pointer items-center rounded-md px-3 text-xs font-medium transition-colors sm:min-h-0 sm:px-2.5 sm:py-1",
                      on
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {value === "concise" ? t("docs.mode.concise") : t("docs.mode.full")}
                  </button>
                );
              })}
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={copyPage}
              className="shrink-0"
              aria-busy={copyStatus === "copying" || undefined}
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
            {copyFailed && (
              <CopyFeedback message={copyFailedLabel} className="w-full text-right" />
            )}
          </div>
          <div ref={bodyRef} role="tabpanel" className="scroll-mt-20 min-w-0 space-y-3">
            {onParameters ? (
              <DocsParameters
                pages={pages}
                activeId={activePage?.id ?? null}
                onSelect={toParameters}
              />
            ) : activeChapter?.content ? (
              mode === "concise" && activeChapter.conciseContent
                ? activeChapter.conciseContent
                : activeChapter.content
            ) : chapter === "catalog" ? (
              catalogue ?? null
            ) : (
              <DocsContent
                section={chapter as ProseUserDocId}
                mode={mode}
                baseUrl={base}
                openaiBase={openaiBase}
                anthropicBase={anthropicBase}
              />
            )}
          </div>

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

        <button
          type="button"
          onClick={() => setNavOpen((open) => !open)}
          aria-label={outlineLabel}
          aria-expanded={navOpen}
          className="fixed bottom-5 right-5 z-40 flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-float lg:hidden"
        >
          {navOpen ? <X className="h-5 w-5" /> : <ListTree className="h-5 w-5" />}
        </button>

        <aside
          aria-label={outlineLabel}
          className={cn(
            "rounded-md border border-border bg-card p-3 lg:order-first",
            "lg:sticky lg:top-20 lg:z-auto lg:block lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:rounded-none lg:border-0 lg:border-r lg:border-border lg:bg-transparent lg:py-1 lg:pl-0 lg:pr-4",
            navOpen
              ? "fixed right-4 top-20 bottom-20 z-50 block w-72 max-w-[calc(100vw-2rem)] overflow-y-auto shadow-float"
              : "hidden lg:block",
          )}
        >
          <p className="mb-2 text-lg font-medium text-foreground">
            {outlineLabel}
          </p>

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
                  onClick={() => toGuide(g)}
                  className={cn(
                    "min-h-10 cursor-pointer rounded-md px-2.5 py-1.5 text-left transition-colors sm:min-h-0",
                    on
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className="block truncate text-xs font-medium">{g.label}</span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {g.countLabel}
                  </span>
                </button>
              );
            })}
          </div>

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
                    "block min-h-10 w-full cursor-pointer truncate rounded-md px-2.5 py-1.5 text-left text-sm transition-colors sm:min-h-0",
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

          {pages.length > 0 && (
            <div className="mt-3 space-y-1 border-t border-border pt-2">
              <p className="px-2.5 pb-1 text-xs font-medium text-muted-foreground">
                {parametersLabel}
              </p>
              {pages.map((p, i) => {
                const on = onParameters && p.id === activePage?.id;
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
            </div>
          )}
        </aside>
      </div>
      </div>
    </DocsModeProvider>
  );
}

/** The chapter list a caller still passes around, for the outline it renders. */
export type { DocSection };
