"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useT } from "@/components/i18n/I18nProvider";
import type { AssistantChatSession } from "@/features/assistant/hooks/useAssistantSession";

export interface HistoryThread {
  id: string;
  title: string;
}

/**
 * The complete thread manager (new, search, rename, delete, select). Shared
 * by the inline desktop pane and the mobile drawer so neither loses features.
 */
export function AssistantThreadList({
  session,
  webSearchDefault,
  onPicked,
}: {
  session: AssistantChatSession;
  webSearchDefault: boolean;
  onPicked?: () => void;
}) {
  const {
    t,
    newThread,
    busy,
    historyError,
    threads,
    threadQuery,
    setThreadQuery,
    renamingId,
    renameDraft,
    setRenameDraft,
    commitRename,
    cancelRename,
    threadId,
    writeLastThread,
    setThreadId,
    setError,
    setWebSearch,
    startRename,
    requestRemoveThread,
    deletingId,
  } = session;

  const q = threadQuery.trim().toLowerCase();
  const visible = q ? threads.filter((th) => th.title.toLowerCase().includes(q)) : threads;

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => {
          newThread();
          onPicked?.();
        }}
        disabled={busy}
        className="mb-2 flex h-10 w-full items-center justify-start rounded-md border border-border bg-background px-3 text-sm text-foreground transition-colors hover:bg-accent disabled:opacity-50"
      >
        <Plus className="mr-1.5 h-4 w-4" aria-hidden />
        {t("assistant.newThread")}
      </button>
      {historyError && (
        <p className="rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          {historyError}
        </p>
      )}
      {threads.length > 0 && (
        <input
          type="search"
          value={threadQuery}
          onChange={(e) => setThreadQuery(e.target.value)}
          placeholder={t("assistant.searchThreadsPlaceholder")}
          aria-label={t("assistant.searchThreads")}
          className="mb-2 h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
        />
      )}
      {visible.length === 0 && (
        <p className="px-1 py-3 text-sm text-muted-foreground">{t("assistant.noHistory")}</p>
      )}
      <div className="space-y-1">
        {visible.map((th) => {
          const renaming = renamingId === th.id;
          return (
            <div
              key={th.id}
              className={`group flex items-center rounded-md pr-1 focus-within:bg-accent ${
                th.id === threadId ? "bg-accent font-medium" : "hover:bg-accent"
              }`}
            >
              {renaming ? (
                <input
                  value={renameDraft}
                  autoFocus
                  maxLength={120}
                  aria-label={t("assistant.renameThread")}
                  title={t("assistant.renameThreadHint")}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => void commitRename(th.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void commitRename(th.id);
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      cancelRename();
                    }
                  }}
                  className="min-w-0 flex-1 rounded bg-background px-2 py-1.5 text-sm outline-none ring-1 ring-ring"
                />
              ) : (
                <button
                  type="button"
                  disabled={busy && th.id !== threadId}
                  onClick={() => {
                    if (busy && th.id !== threadId) return;
                    writeLastThread(th.id);
                    setThreadId(th.id);
                    setError(null);
                    setWebSearch(th.webSearch ?? webSearchDefault);
                    onPicked?.();
                  }}
                  title={th.title}
                  className="min-w-0 flex-1 truncate rounded-md px-2 py-2 text-left text-sm leading-snug disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {th.title}
                </button>
              )}
              {!renaming && (
                <>
                  <button
                    type="button"
                    onClick={() => startRename(th)}
                    aria-label={t("assistant.renameThread")}
                    title={t("assistant.renameThreadHint")}
                    className="shrink-0 rounded p-2 text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => requestRemoveThread(th)}
                    disabled={deletingId === th.id}
                    aria-label={t("assistant.deleteThread")}
                    title={t("assistant.deleteThread")}
                    className="shrink-0 rounded p-2 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Desktop inline history pane (lg+). Unmounts when closed so hidden rows never
 * take keyboard focus. Below lg the same list renders inside the left drawer.
 */
export function AssistantHistoryPane({
  session,
  webSearchDefault,
  open,
  onToggle,
}: {
  session: AssistantChatSession;
  webSearchDefault: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const t = useT();
  if (!open) return null;
  return (
    <aside
      id="assistant-history-pane"
      className="hidden w-60 shrink-0 flex-col border-r border-border bg-sidebar lg:flex"
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-sidebar-border px-3">
        <span className="text-xs font-medium text-muted-foreground">
          {t("assistant.history")}
        </span>
        <button
          type="button"
          onClick={onToggle}
          title={t("assistant.history")}
          aria-label={t("assistant.history")}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          ×
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <AssistantThreadList session={session} webSearchDefault={webSearchDefault} />
      </div>
    </aside>
  );
}