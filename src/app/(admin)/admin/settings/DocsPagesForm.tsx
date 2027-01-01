"use client";

/**
 * src/app/(admin)/admin/settings/DocsPagesForm.tsx
 *
 * The operator's own documentation pages.
 *
 * Its own form and its own save. It used to share one button with the site copy
 * and the per-model notes, so editing a page and saving also rewrote every
 * other field in the form from whatever the form was holding — including fields
 * a half-finished edit had left blank.
 *
 * It has one home now: `/admin/model-notes`, below the model list, folded shut
 * because the list is what that page is for.
 */
import { useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { CollapsibleCard } from "@/components/ui/CollapsibleCard";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { validatePage, type DocPage } from "@/lib/docs/custom";
import { useSettingsSave } from "@/components/admin/useSettingsSave";
import { cn } from "@/lib/utils";

/**
 * The editable shape of a page, before it is trimmed on the way to the API.
 *
 * `open`, `rowKey` and `persistedId` are editor state only. They never reach
 * `pageFields`, so they cannot end up in a save payload.
 */
export type DocPageInput = Partial<DocPage> & { open?: boolean };

export interface DocPageRow extends DocPageInput {
  /** Stable React key; survives moves and collapses. Never sent to the API. */
  rowKey: string;
  /** The id already stored on the server, or null while this row is new. */
  persistedId: string | null;
}

/**
 * The fields a page row is edited by; the rest of `DocPage` is not editable here.
 *
 * There is deliberately no chapter field. All operator pages live in the one
 * Reference guide, so a stale chapter value must never be written back.
 */
const pageFields = (p: DocPageInput): DocPage => ({
  id: p.id ?? "",
  title: p.title ?? "",
  body: p.body ?? "",
  ...(p.hidden ? { hidden: true } : {}),
  ...(p.order === undefined ? {} : { order: p.order }),
});

/** A row somebody opened and never filled in. */
function isBlank(p: DocPageInput): boolean {
  return !p.id?.trim() && !p.title?.trim() && !p.body?.trim();
}

/**
 * Whether this row's id is fixed.
 *
 * This follows the row's committed state, never the text currently in the
 * input. A new row stays editable while it is typed, corrected, moved or
 * folded. It locks only after that exact non-empty id has been saved.
 */
export function idLocked(p: Pick<DocPageRow, "persistedId">): boolean {
  return Boolean(p.persistedId);
}

/** Build editor rows from the server's stored pages. */
export function docPageRows(initial: readonly DocPageInput[]): DocPageRow[] {
  return initial.map((page, index) => ({
    ...page,
    rowKey: `page-${index}`,
    persistedId: page.id?.trim() || null,
  }));
}

/** Add one fresh, open row; blank rows are ignored by the payload builder. */
export function addDocPageRow(pages: readonly DocPageRow[], rowKey: string): DocPageRow[] {
  return [
    ...pages,
    {
      rowKey,
      persistedId: null,
      id: "",
      title: "",
      body: "",
      order: pages.length,
      open: true,
    },
  ];
}

/** Patch one row by its stable key so an in-flight save cannot hit a moved row. */
export function patchDocPageRow(
  pages: readonly DocPageRow[],
  rowKey: string,
  next: Partial<DocPageInput>,
): DocPageRow[] {
  return pages.map((page) => (page.rowKey === rowKey ? { ...page, ...next } : page));
}

/** Move a row and renumber the stored order, keeping its editor identity. */
export function moveDocPageRow(
  pages: readonly DocPageRow[],
  index: number,
  delta: number,
): DocPageRow[] {
  const to = index + delta;
  if (to < 0 || to >= pages.length) return [...pages];
  const next = [...pages];
  [next[index], next[to]] = [next[to], next[index]];
  return next.map((page, order) => ({ ...page, order }));
}

/**
 * Local validation, so an unusable page is refused before a round trip.
 *
 * A completely blank row is dropped on save rather than blocking the rows
 * around it. Any row with content must have a valid unique id; duplicates are
 * reported beside both rows.
 */
export function docPageProblems(
  pages: readonly DocPageInput[],
  t: (key: string) => string,
): Array<string | null> {
  return pages.map((page, index) => {
    if (isBlank(page)) return null;
    if (validatePage(pageFields(page))) return t("admin.docsSettings.pageInvalidId");
    const id = (page.id ?? "").trim();
    const duplicate = pages.some(
      (other, otherIndex) => otherIndex !== index && (other.id ?? "").trim() === id,
    );
    return duplicate ? t("admin.docsSettings.pageDuplicate") : null;
  });
}

function buildDocPages(
  pages: readonly DocPageInput[],
  submittedIds?: Map<string, string>,
): unknown[] {
  return (
    pages
      .map((page, index) => {
        const fields = pageFields(page);
        const id = fields.id.trim();
        const title = fields.title.trim();
        const rowKey = (page as Partial<DocPageRow>).rowKey;
        if (submittedIds && rowKey && id && title) submittedIds.set(rowKey, id);
        return {
          id,
          title,
          body: fields.body,
          ...(fields.hidden ? { hidden: true } : {}),
          order: fields.order ?? index,
        };
      })
      // A row nobody filled in is not published as an unlinkable entry.
      .filter((page) => page.id && page.title)
  );
}

/** The request body for this form, and nothing else. */
export function docsPagesPayload(pages: readonly DocPageInput[]): { docPages: unknown[] } {
  return { docPages: buildDocPages(pages) };
}

export interface DocPagesSavePlan {
  payload: { docPages: unknown[] };
  /** rowKey -> exact id sent to the server for rows included in this save. */
  submittedIds: Map<string, string>;
}

/** Snapshot one save so late edits cannot make an old response lock a new id. */
export function docPagesSavePlan(pages: readonly DocPageRow[]): DocPagesSavePlan {
  const submittedIds = new Map<string, string>();
  return {
    payload: { docPages: buildDocPages(pages, submittedIds) },
    submittedIds,
  };
}

/**
 * Apply a save response to the latest rows.
 *
 * A failed save keeps every draft editable. A successful save locks only the
 * rows whose id still matches the exact id sent in that save; blank rows and
 * rows edited while the request was in flight stay writable.
 */
export function applyDocPagesSaveResult(
  pages: readonly DocPageRow[],
  plan: Pick<DocPagesSavePlan, "submittedIds">,
  succeeded: boolean,
): DocPageRow[] {
  if (!succeeded) return [...pages];
  return pages.map((page) => {
    const submittedId = plan.submittedIds.get(page.rowKey);
    if (!submittedId || page.persistedId || (page.id ?? "").trim() !== submittedId) return page;
    return { ...page, persistedId: submittedId };
  });
}

export function DocsPagesForm({ initial }: { initial: readonly DocPageInput[] }) {
  const t = useT();
  const { save, busy, message } = useSettingsSave();
  const [pages, setPages] = useState<DocPageRow[]>(() => docPageRows(initial));
  const nextRowKey = useRef(initial.length);

  const patchPage = (rowKey: string, next: Partial<DocPageInput>) =>
    setPages((prev) => patchDocPageRow(prev, rowKey, next));

  const addPage = () => {
    const rowKey = `page-${nextRowKey.current++}`;
    setPages((prev) => addDocPageRow(prev, rowKey));
  };

  const removePage = (index: number) =>
    setPages((prev) => prev.filter((_, i) => i !== index));

  const movePage = (index: number, delta: number) =>
    setPages((prev) => moveDocPageRow(prev, index, delta));

  const pageProblems = docPageProblems(pages, t);
  const pagesOk = pageProblems.every((problem) => problem === null);

  return (
    <CollapsibleCard
      title={t("admin.docsSettings.pagesTitle")}
      meta={t("admin.docsSettings.pageCount", { n: pages.length })}
      defaultOpen
      keepMounted
    >
      {pages.length === 0 && (
        <p className="text-sm text-muted-foreground">{t("admin.docsSettings.pagesEmpty")}</p>
      )}

      <div className="space-y-3">
        {pages.map((p, i) => {
          const problem = pageProblems[i];
          const isOpen = p.open === true;
          const locked = idLocked(p);
          return (
            <div
              key={p.rowKey}
              className={cn(
                "rounded-lg border",
                problem ? "border-destructive/50" : "border-border",
              )}
            >
              <div className="flex flex-wrap items-start gap-2 px-3 py-2">
                <button
                  type="button"
                  onClick={() => patchPage(p.rowKey, { open: !isOpen })}
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? `page-fields-${i}` : undefined}
                  className="flex min-w-0 flex-1 basis-40 items-start gap-2 rounded py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ChevronDown
                    className={cn(
                      "mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                      !isOpen && "-rotate-90",
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {p.title?.trim() || t("admin.docsSettings.pageUntitled")}
                    </span>
                    <span className="block truncate font-mono text-xs text-muted-foreground">
                      {p.id?.trim() || "—"}
                    </span>
                  </span>
                  {p.hidden && (
                    <Badge tone="neutral" className="mt-0.5">
                      {t("admin.docsSettings.pageDraftBadge")}
                    </Badge>
                  )}
                </button>
                <div className="ml-auto flex shrink-0 items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => movePage(i, -1)}
                    disabled={i === 0}
                    aria-label={t("admin.docsSettings.pageUp")}
                  >
                    ↑
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => movePage(i, 1)}
                    disabled={i === pages.length - 1}
                    aria-label={t("admin.docsSettings.pageDown")}
                  >
                    ↓
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => removePage(i)}
                    aria-label={t("admin.docsSettings.pageDelete")}
                  >
                    {t("admin.docsSettings.pageDelete")}
                  </Button>
                </div>
              </div>

              {/* Outside the folded fields: a row that is refused has to say so
                  while it is shut, or the list looks healthy and the save
                  button refuses to work for no visible reason. */}
              {problem && (
                <p className="px-3 pb-2 text-xs text-destructive">{problem}</p>
              )}

              {isOpen && (
                <div id={`page-fields-${i}`} className="space-y-3 border-t px-3 pb-3 pt-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="min-w-0">
                      <label htmlFor={`page-id-${i}`} className="block text-xs font-medium text-foreground">
                        {t("admin.docsSettings.pageId")}
                      </label>
                      <input
                        id={`page-id-${i}`}
                        value={p.id ?? ""}
                        readOnly={locked}
                        aria-readonly={locked}
                        onChange={(e) => patchPage(p.rowKey, { id: e.target.value })}
                        placeholder="rate-limits"
                        className={`mt-1 h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          locked ? "opacity-70" : ""
                        }`}
                      />
                    </div>
                    <div className="min-w-0">
                      <label htmlFor={`page-title-${i}`} className="block text-xs font-medium text-foreground">
                        {t("admin.docsSettings.pageTitle")}
                      </label>
                      <input
                        id={`page-title-${i}`}
                        value={p.title ?? ""}
                        onChange={(e) => patchPage(p.rowKey, { title: e.target.value })}
                        className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor={`page-body-${i}`} className="block text-xs font-medium text-foreground">
                      {t("admin.docsSettings.pageBody")}
                    </label>
                    <textarea
                      id={`page-body-${i}`}
                      value={p.body ?? ""}
                      onChange={(e) => patchPage(p.rowKey, { body: e.target.value })}
                      rows={10}
                      className="mt-1 w-full rounded-md border border-input bg-background p-3 font-mono text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={p.hidden ?? false}
                      onChange={(e) => patchPage(p.rowKey, { hidden: e.target.checked })}
                    />
                    {t("admin.docsSettings.pageHidden")}
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-3">
        <Button size="sm" variant="outline" onClick={addPage}>
          {t("admin.docsSettings.pageNew")}
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          onClick={async () => {
            // A page that cannot be published is not silently dropped on the way
            // past. The reason is already rendered beside this button, so there
            // is nothing to send.
            if (busy || !pagesOk) return;
            const plan = docPagesSavePlan(pages);
            const succeeded = await save(plan.payload);
            setPages((current) => applyDocPagesSaveResult(current, plan, succeeded));
          }}
          disabled={busy}
          aria-busy={busy || undefined}
        >
          {busy ? t("admin.docsSettings.saving") : t("admin.docsSettings.save")}
        </Button>
        {!pagesOk && (
          <span className="text-sm text-destructive">{t("admin.docsSettings.pageFixFirst")}</span>
        )}
        {pagesOk && message && (
          <span className={`text-sm ${message.ok ? "text-muted-foreground" : "text-destructive"}`}>
            {message.text}
          </span>
        )}
      </div>
    </CollapsibleCard>
  );
}
