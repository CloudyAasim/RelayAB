/**
 * The operator-written parameters guide, one page at a time. Its URL page id
 * stays addressable and the reader supplies the same transport controls as the
 * built-in chapters.
 */
"use client";

import { Button } from "@/components/ui/Button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DocTask } from "@/components/docs/DocBlocks";
import { useT } from "@/components/i18n/I18nProvider";
import { markdownToHtml } from "@/lib/markdown";
import type { DocPage } from "@/lib/docs/custom";

const PROSE =
  "prose prose-sm max-w-none break-words text-foreground prose-headings:mt-4 prose-headings:mb-2 prose-p:my-2 prose-pre:my-3 prose-pre:max-w-full prose-pre:overflow-x-auto prose-pre:bg-muted/60 prose-code:before:content-none prose-code:after:content-none prose-a:text-primary";

export function DocsParameters({
  pages,
  activeId,
  onSelect,
}: {
  pages: readonly DocPage[];
  /** The page on screen. Always one of `pages`; the caller resolves it. */
  activeId: string | null;
  onSelect: (id: string) => void;
}) {
  const t = useT();

  if (pages.length === 0) {
    return (
      <DocTask title={t("docs.notes.title")}>
        <p className="text-sm text-muted-foreground">{t("docs.notes.empty")}</p>
      </DocTask>
    );
  }

  const at = Math.max(
    0,
    pages.findIndex((p) => p.id === activeId),
  );
  const page = pages[at];
  const prev = at > 0 ? pages[at - 1] : null;
  const next = at < pages.length - 1 ? pages[at + 1] : null;
  // Operator pages usually start with their own H1; drop it so the page title
  // is rendered once in the reader's heading.
  const body = page.body.replace(/^\s*#\s+[^\n]*\n+/, "");

  return (
    <DocTask title={page.title}>
      <article id={page.id} className="min-w-0 scroll-mt-20">
        <div
          className={PROSE}
          dangerouslySetInnerHTML={{ __html: markdownToHtml(body) }}
        />
      </article>
      <div className="flex items-center justify-between gap-2 border-t border-border pt-2 text-xs">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          disabled={!prev}
          aria-label={prev ? prev.title : t("docs.notes.prev")}
          title={prev ? prev.title : t("docs.notes.prev")}
          onClick={() => prev && onSelect(prev.id)}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </Button>
        <span className="shrink-0 text-muted-foreground">
          {t("docs.notes.pageLabel", { n: at + 1, total: pages.length })}
        </span>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          disabled={!next}
          aria-label={next ? next.title : t("docs.notes.next")}
          title={next ? next.title : t("docs.notes.next")}
          onClick={() => next && onSelect(next.id)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </DocTask>
  );
}
