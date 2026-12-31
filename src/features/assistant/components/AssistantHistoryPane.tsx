"use client";

import { Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";

export interface HistoryThread {
  id: string;
  title: string;
}

export function AssistantHistoryPane<T extends HistoryThread>({
  threads,
  activeId,
  busy,
  onNew,
  onSelect,
}: {
  threads: T[];
  activeId: string | null;
  busy: boolean;
  onNew: () => void;
  onSelect: (thread: T) => void;
}) {
  const t = useT();
  return (
    <aside className="hidden w-60 shrink-0 flex-col border-r border-border bg-sidebar lg:flex">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-sidebar-border px-3">
        <span className="font-mono text-xs uppercase tracking-[0.1em] text-muted-foreground">
          {t("assistant.history")}
        </span>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          onClick={onNew}
          disabled={busy}
          title={t("assistant.newThread")}
          aria-label={t("assistant.newThread")}
          className="h-8 w-8"
        >
          <Plus className="h-4 w-4" aria-hidden />
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto p-2">
        {threads.length === 0 ? (
          <p className="px-2 py-3 text-xs text-muted-foreground">{t("assistant.noHistory")}</p>
        ) : (
          <ul className="space-y-1">
            {threads.map((th) => (
              <li key={th.id}>
                <button
                  type="button"
                  disabled={busy && th.id !== activeId}
                  onClick={() => onSelect(th)}
                  title={th.title}
                  className={`block w-full truncate rounded px-2 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    th.id === activeId
                      ? "bg-primary/10 font-medium text-primary"
                      : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
                  }`}
                >
                  {th.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
