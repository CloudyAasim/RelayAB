"use client";

import { useEffect, useState } from "react";

/**
 * app/(user)/dashboard/assistant/AssistantChat.tsx
 *
 * The assistant workbench shell. One state per surface:
 * - History: an inline collapsible pane on lg+ (toggle in the toolbar, and a
 *   close button inside the pane), or the left sheet drawer below lg. Never both.
 * - Settings and pending changes: right-hand sheet drawers, mutually exclusive.
 * - No permanent right context pane repeating the toolbar buttons.
 */
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { PanelLeft, Plus, Settings } from "lucide-react";
import { AssistantHistoryPane } from "@/features/assistant/components/AssistantHistoryPane";
import { Conversation } from "@/features/assistant/components/Conversation";
import { Composer } from "@/features/assistant/components/Composer";
import { AssistantDrawers } from "@/features/assistant/components/AssistantDrawers";
import {
  useAssistantSession,
  type AssistantChatProps,
} from "@/features/assistant/hooks/useAssistantSession";

const HISTORY_COLLAPSE_KEY = "relayab-assistant-history-collapsed";

export function AssistantChat(props: AssistantChatProps) {
  const session = useAssistantSession(props);
  const {
    t,
    config,
    busy,
    newThread,
    historyCount,
    setHistoryOpen,
    pendingCount,
    setPendingOpen,
    setSettingsOpen,
    effectiveModelLabel,
  } = session;

  // Desktop inline history visibility. Default: open on wide screens (>=1280),
  // closed on narrower laptops so the conversation keeps room.
  const [historyOpenDesktop, setHistoryOpenDesktop] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return window.innerWidth >= 1280;
  });
  useEffect(() => {
    try {
      const saved = localStorage.getItem(HISTORY_COLLAPSE_KEY);
      if (saved === "1") setHistoryOpenDesktop(false);
      else if (saved === "0") setHistoryOpenDesktop(true);
      else setHistoryOpenDesktop(window.innerWidth >= 1280);
    } catch {
      setHistoryOpenDesktop(window.innerWidth >= 1280);
    }
  }, []);

  const setDesktopOpen = (open: boolean) => {
    setHistoryOpenDesktop(open);
    try {
      localStorage.setItem(HISTORY_COLLAPSE_KEY, open ? "0" : "1");
    } catch { /* private mode */ }
  };

  const toggleHistory = () => {
    const isDesktopWide = typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
    if (isDesktopWide) {
      setDesktopOpen(!historyOpenDesktop);
    } else {
      setHistoryOpen(true);
    }
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      {/* ---- toolbar: history toggle on the left, settings / model on the right ---- */}
      <div className="mx-auto flex w-full max-w-4xl shrink-0 items-center gap-1.5 border-b border-border px-2 pt-2 pb-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={toggleHistory}
          title={t("assistant.history")}
          aria-label={t("assistant.history")}
        >
          <PanelLeft className="h-4 w-4" aria-hidden />
          <span className="ml-1.5 hidden sm:inline">{t("assistant.history")}</span>
          {historyCount > 0 && (
            <span className="ml-1 text-xs text-muted-foreground">{historyCount}</span>
          )}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => newThread()}
          disabled={busy}
          title={t("assistant.newThread")}
        >
          <Plus className="h-4 w-4" aria-hidden />
          <span className="ml-1.5 hidden sm:inline">{t("assistant.newThread")}</span>
        </Button>

        <div className="flex-1" />

        {props.pendingPanel && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setPendingOpen(true)}
          >
            {t("actions.titleShort")}
            {pendingCount > 0 && (
              <Badge tone="warning" className="ml-1.5">
                {pendingCount}
              </Badge>
            )}
          </Button>
        )}

        {config.model && (
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="hidden max-w-[14rem] truncate rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:inline-block"
            title={effectiveModelLabel}
          >
            {effectiveModelLabel}
          </button>
        )}

        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => setSettingsOpen(true)}
          title={t("assistant.settings.title")}
          aria-label={t("assistant.settings.title")}
        >
          <Settings className="h-4 w-4" aria-hidden />
        </Button>
      </div>

      {/* ---- body: optional inline history + conversation/composer ---- */}
      <div className="flex min-h-0 flex-1">
        <AssistantHistoryPane
          session={session}
          webSearchDefault={props.webSearchDefault}
          open={historyOpenDesktop}
          onToggle={() => setDesktopOpen(false)}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <Conversation session={session} />
          <Composer session={session} webSearchAvailable={props.webSearchAvailable} />
        </div>
      </div>

      <AssistantDrawers
        session={session}
        settingsPanel={props.settingsPanel}
        pendingPanel={props.pendingPanel}
        webSearchDefault={props.webSearchDefault}
      />
    </div>
  );
}