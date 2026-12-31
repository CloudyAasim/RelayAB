"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/Sheet";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Copy, ListTree } from "lucide-react";
import { DocsContent } from "@/app/(user)/dashboard/docs/DocsContent";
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
 * One reader for the public, account and admin docs.
 *
 * The index is a compact searchable group list on desktop and a focus-trapped
 * Sheet on mobile. The body gets one nearby tool row; there is no second page
 * title, no summary paragraph and no large previous/next cards.
 */
function ModeToggle({
  mode,
  onChange,
}: {
  mode: DocsMode;
  onChange: (mode: DocsMode) => void;
}) {
  const t = useT();
  return (
    <div
      role="group"
      aria-label={t("docs.mode.label")}
      className="inline-flex shrink-0 rounded-md border border-border bg-card p-0.5"
    >
      {(["concise", "full"] as const).map((value) => {
        const on = mode === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(value)}
            className={cn(
              "inline-flex h-8 cursor-pointer items-center rounded px-2 text-sm font-medium transition-colors",
              on
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {value === "concise" ? t("docs.mode.concise") : t("docs.mode.full")}
          </button>
        );
      })}
    </div>
  );
}

function DocsIndex({
  groups,
  activeGuide,
  chapter,
  activePageId,
  onParameters,
  onSelectChapter,
  onSelectPage,
  parametersLabel,
  searchLabel,
  searchPlaceholder,
  query,
  onQueryChange,
  outlineLabel,
}: {
  groups: DocGuide[];
  activeGuide: GuideId;
  chapter: string;
  activePageId: string | null;
  onParameters: boolean;
  onSelectChapter: (id: string) => void;
  onSelectPage: (id: string) => void;
  parametersLabel?: string;
  searchLabel?: string;
  searchPlaceholder?: string;
  query: string;
  onQueryChange: (value: string) => void;
  outlineLabel: string;
}) {
  const total = groups.reduce((sum, group) => sum + group.chapters.length + group.pages.length, 0);
  const showSearch = total > 4 || query.trim().length > 0;

  return (
    <div className="min-w-0 space-y-4">
      {showSearch && searchLabel && (
        <Input
          label={searchLabel}
          placeholder={searchPlaceholder}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
      )}
      <nav aria-label={outlineLabel} className="space-y-4">
        {groups.map((group) => (
          <div key={group.id} className="space-y-1">
            <div className="flex items-center justify-between gap-2 px-2 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
              <span className="truncate">{group.label}</span>
              {!query.trim() && <span className="shrink-0">{group.countLabel}</span>}
            </div>
            {group.chapters.map((item) => {
              const on = !onParameters && item.id === chapter;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectChapter(item.id)}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "block min-h-10 w-full cursor-pointer truncate rounded-md px-2.5 py-1.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-0",
                    on
                      ? "bg-primary/10 font-medium text-primary"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              );
            })}
            {group.pages.length > 0 && (
              <div className="space-y-1 pt-1">
                <p className="px-2 text-xs font-medium text-muted-foreground">
                  {parametersLabel}
                </p>
                {group.pages.map((page) => {
                  const on =
                    activeGuide === group.id &&
                    onParameters &&
                    page.id === activePageId;
                  return (
                    <button
                      key={page.id}
                      type="button"
                      onClick={() => onSelectPage(page.id)}
                      aria-current={on ? "page" : undefined}
                      title={page.title}
                      className={cn(
                        "block w-full truncate rounded-md px-2.5 py-1.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        on
                          ? "bg-primary/10 font-medium text-primary"
                          : "text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      {page.title}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </nav>
    </div>
  );
}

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
  supportContact,
  supportLabel,
}: {
  guides: DocGuide[];
  /** From the route, so a deep link opens the right chapter. */
  initial: string;
  /** Which page of the parameters guide a deep link names. */
  initialPage: string | null;
  basePath: string;
  base: string;
  openaiBase: string;
  anthropicBase: string;
  /** The live model catalogue, when this deployment shows one. */
  catalogue?: ReactNode;
  /** Heading for the operator's pages inside the Reference guide. */
  parametersLabel?: string;
  /** Accessible labels for the compact previous/next controls. */
  prevChapterLabel: string;
  nextChapterLabel: string;
  outlineLabel: string;
  copyPageLabel: string;
  copiedLabel: string;
  copyFailedLabel: string;
  /** Optional: filter the chapter list. */
  searchLabel?: string;
  searchPlaceholder?: string;
  /** Site support contact, shown once at the bottom of the user docs page. */
  supportContact?: string;
  supportLabel?: string;
}) {
  const t = useT();
  const findGuideForChapter = (id: string): GuideId =>
    guides.find((guide) => guide.chapters.some((chapter) => chapter.id === id))?.id ??
    guides[0].id;
  const chapterExists = (id: string): boolean =>
    guides.some((guide) =>
      guide.chapters.some(
        (chapter) => chapter.id === id && (chapter.id !== "catalog" || Boolean(catalogue)),
      ),
    );

  const [guide, setGuide] = useState<GuideId>(() => {
    if (initial === PARAMETERS_SECTION) return findGuideForChapter("protocols");
    return findGuideForChapter(initial);
  });
  const [chapter, setChapter] = useState<string>(() => {
    if (initial === PARAMETERS_SECTION) return PARAMETERS_SECTION;
    return chapterExists(initial) ? initial : (guides[0]?.chapters[0]?.id ?? "start");
  });
  const [pageId, setPageId] = useState<string | null>(initialPage);
  const { status: copyStatus, copy, reset: resetCopy } = useCopyFeedback();
  const copied = copyStatus === "copied";
  const copyFailed = copyStatus === "failed";
  const [query, setQuery] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  const [mode, setMode] = useState<DocsMode>(DOCS_MODE_DEFAULT);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const currentGuide = guides.find((item) => item.id === guide) ?? guides[0];
  const chapters = useMemo(
    () => currentGuide.chapters.filter((item) => item.id !== "catalog" || catalogue),
    [currentGuide.chapters, catalogue],
  );
  const pages = currentGuide.pages;
  const onParameters = chapter === PARAMETERS_SECTION && pages.length > 0;
  const activeChapter = chapters.find((item) => item.id === chapter);
  const activePage = pages.find((item) => item.id === pageId) ?? pages[0] ?? null;
  const activeTitle = onParameters
    ? activePage?.title ?? parametersLabel ?? outlineLabel
    : activeChapter?.label ?? chapter;

  const allGroups = useMemo(
    () =>
      guides.map((item) => ({
        ...item,
        chapters: item.chapters.filter(
          (entry) => entry.id !== "catalog" || Boolean(catalogue),
        ),
      })),
    [guides, catalogue],
  );
  const visibleGroups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return allGroups;
    return allGroups
      .map((item) => ({
        ...item,
        chapters: item.chapters.filter((entry) =>
          entry.label.toLowerCase().includes(needle),
        ),
        pages: item.pages.filter((page) => page.title.toLowerCase().includes(needle)),
      }))
      .filter((item) => item.chapters.length > 0 || item.pages.length > 0);
  }, [allGroups, query]);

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

  function scrollBody() {
    requestAnimationFrame(() => {
      bodyRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }

  function updateUrl(next: string) {
    if (typeof window === "undefined") return;
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== next) window.history.pushState(null, "", next);
  }

  useEffect(() => {
    const nextGuide =
      initial === PARAMETERS_SECTION ? findGuideForChapter("protocols") : findGuideForChapter(initial);
    const nextChapter =
      initial === PARAMETERS_SECTION
        ? PARAMETERS_SECTION
        : chapterExists(initial)
          ? initial
          : (guides[0]?.chapters[0]?.id ?? "start");
    setGuide(nextGuide);
    setChapter(nextChapter);
    setPageId(initialPage);
    setQuery("");
    setNavOpen(false);
    // The route props are the source of truth on refresh and client navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial, initialPage, guides, catalogue]);

  useEffect(() => {
    const sync = () => {
      const cleanPath = window.location.pathname.replace(/\/+$/, "");
      const rootPath = basePath.replace(/\/+$/, "");
      const parts = window.location.pathname.split("/").filter(Boolean);
      const slug = parts.pop() ?? "";
      const wanted = new URLSearchParams(window.location.search).get("p");
      if (slug === PARAMETERS_SECTION) {
        const ref = guides.find((item) => item.pages.length > 0) ?? guides[0];
        setGuide(ref.id);
        setChapter(PARAMETERS_SECTION);
        setPageId(wanted);
      } else if (cleanPath === rootPath) {
        const fallback = chapterExists(initial)
          ? initial
          : (guides[0]?.chapters[0]?.id ?? "start");
        const owner = guides.find((item) =>
          item.chapters.some((entry) => entry.id === fallback),
        );
        setGuide(owner?.id ?? guides[0].id);
        setChapter(fallback);
        setPageId(null);
      } else {
        const owner = guides.find((item) =>
          item.chapters.some(
            (entry) => entry.id === slug && (entry.id !== "catalog" || Boolean(catalogue)),
          ),
        );
        if (owner) {
          setGuide(owner.id);
          setChapter(slug);
          setPageId(null);
        }
      }
      setQuery("");
      setNavOpen(false);
      scrollBody();
    };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [guides, catalogue]);

  function toIntegration(id: string) {
    const owner = guides.find((item) => item.chapters.some((entry) => entry.id === id));
    if (owner) setGuide(owner.id);
    setChapter(id);
    setPageId(null);
    setQuery("");
    updateUrl(`${basePath}/${id}`);
    setNavOpen(false);
    scrollBody();
  }

  function toParameters(id: string) {
    const ref = guides.find((item) => item.pages.length > 0) ?? guides[0];
    setGuide(ref.id);
    setChapter(PARAMETERS_SECTION);
    setPageId(id);
    setQuery("");
    updateUrl(`${basePath}/${PARAMETERS_SECTION}?p=${encodeURIComponent(id)}`);
    setNavOpen(false);
    scrollBody();
  }

  async function copyPage() {
    const body = bodyRef.current;
    if (!body) return;
    await copy(body.innerText.trim());
  }

  useEffect(() => {
    resetCopy();
  }, [guide, chapter, pageId, mode, resetCopy]);

  const chapterIndex = onParameters ? -1 : chapters.findIndex((item) => item.id === chapter);
  const prevChapter = chapterIndex > 0 ? chapters[chapterIndex - 1] : null;
  const nextChapter =
    chapterIndex >= 0 && chapterIndex < chapters.length - 1 ? chapters[chapterIndex + 1] : null;

  const index = (
    <DocsIndex
      groups={visibleGroups}
      activeGuide={guide}
      chapter={chapter}
      activePageId={activePage?.id ?? null}
      onParameters={onParameters}
      onSelectChapter={toIntegration}
      onSelectPage={toParameters}
      parametersLabel={parametersLabel}
      searchLabel={searchLabel}
      searchPlaceholder={searchPlaceholder}
      query={query}
      onQueryChange={setQuery}
      outlineLabel={outlineLabel}
    />
  );

  return (
    <DocsModeProvider value={mode}>
      <div className="mx-auto flex w-full min-w-0 max-w-7xl flex-col">
        <div className="grid min-w-0 gap-6 lg:grid-cols-[14.5rem_minmax(0,1fr)] lg:items-start">
          <aside className="hidden min-w-0 lg:sticky lg:top-14 lg:block lg:max-h-[calc(100vh-4rem)] lg:overflow-y-auto lg:border-r lg:border-border lg:pr-4">
            {index}
          </aside>

          <div className="min-w-0">
            <div className="mb-3 flex min-w-0 items-center gap-2">
              <Sheet open={navOpen} onOpenChange={setNavOpen}>
                <SheetTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-w-0 flex-1 justify-start lg:hidden"
                    aria-label={`${outlineLabel}: ${activeTitle}`}
                  >
                    <ListTree className="mr-1.5 h-4 w-4 shrink-0" aria-hidden />
                    <span className="min-w-0 truncate">{activeTitle}</span>
                    <ChevronDown className="ml-auto h-3.5 w-3.5 shrink-0" aria-hidden />
                  </Button>
                </SheetTrigger>
                <SheetContent
                  side="left"
                  className="w-[min(22rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] overflow-y-auto"
                  aria-describedby={undefined}
                >
                  <SheetHeader>
                    <SheetTitle>{outlineLabel}</SheetTitle>
                  </SheetHeader>
                  <div className="mt-4">{index}</div>
                </SheetContent>
              </Sheet>

              {!onParameters && (
                <div className="hidden min-w-0 items-center gap-1 lg:flex">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={!prevChapter}
                    aria-label={prevChapter ? prevChapter.label : prevChapterLabel}
                    title={prevChapter ? prevChapter.label : prevChapterLabel}
                    onClick={() => prevChapter && toIntegration(prevChapter.id)}
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={!nextChapter}
                    aria-label={nextChapter ? nextChapter.label : nextChapterLabel}
                    title={nextChapter ? nextChapter.label : nextChapterLabel}
                    onClick={() => nextChapter && toIntegration(nextChapter.id)}
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              )}
              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                <ModeToggle mode={mode} onChange={chooseMode} />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={copyPage}
                  className="shrink-0"
                  aria-label={copied ? copiedLabel : copyPageLabel}
                  aria-busy={copyStatus === "copying" || undefined}
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 sm:mr-1" aria-hidden />
                  ) : (
                    <Copy className="h-3.5 w-3.5 sm:mr-1" aria-hidden />
                  )}
                  <span className="hidden sm:inline">
                    {copied ? copiedLabel : copyPageLabel}
                  </span>
                </Button>
              </div>
            </div>
            {copyFailed && (
              <CopyFeedback message={copyFailedLabel} className="mb-2" />
            )}

            <div ref={bodyRef} role="tabpanel" className="scroll-mt-20 min-w-0">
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
                  basePath={basePath}
                  baseUrl={base}
                  openaiBase={openaiBase}
                  anthropicBase={anthropicBase}
                />
              )}
            </div>

            {supportContact && (
              <p className="mt-6 border-t border-border pt-3 text-xs text-muted-foreground">
                {supportLabel ? `${supportLabel}: ` : ""}
                {supportContact}
              </p>
            )}
          </div>
        </div>
      </div>
    </DocsModeProvider>
  );
}

/** The chapter list a caller still passes around, for the outline it renders. */
export type { DocSection };
