"use client";

/**
 * app/(user)/dashboard/assistant/AssistantChat.tsx
 *
 * The assistant workbench shell. Session, streaming, upload and voice logic
 * live in `features/assistant/hooks/useAssistantSession`; the reading column,
 * composer and drawers are separate feature components so the screen keeps its
 * familiar layout while each part can evolve without growing this file again.
 */
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Plus, Settings } from "lucide-react";
import { AssistantHistoryPane } from "@/features/assistant/components/AssistantHistoryPane";
import { AssistantContextPane } from "@/features/assistant/components/AssistantContextPane";
import { Conversation } from "@/features/assistant/components/Conversation";
import { Composer } from "@/features/assistant/components/Composer";
import { AssistantDrawers } from "@/features/assistant/components/AssistantDrawers";
import {
  useAssistantSession,
  type AssistantChatProps,
} from "@/features/assistant/hooks/useAssistantSession";

export function AssistantChat(props: AssistantChatProps) {
  const session = useAssistantSession(props);
  const {
    t,
    config,
    busy,
    newThread,
    historyCount,
    openDrawer,
    setHistoryOpen,
    pendingCount,
    setPendingOpen,
    setSettingsOpen,
    threads,
    threadId,
    writeLastThread,
    setThreadId,
    setError,
    setWebSearch,
    effectiveModelLabel,
  } = session;

  return (
    <div className="mx-auto flex h-[calc(100vh-3rem)] h-[calc(100dvh-3rem)] w-full max-w-[1200px] flex-col md:h-[calc(100vh-3.5rem)] md:h-[calc(100dvh-3.5rem)]">
      {/* ---- top bar: a new chat on the left, what is answering on the right ---- */}
      <div className="mx-auto flex w-full max-w-4xl shrink-0 items-center gap-2 border-b pt-2 pb-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={newThread}
          disabled={busy}
          title={t("assistant.newThread")}
        >
          <Plus className="mr-1.5 h-4 w-4" aria-hidden />
          <span className="hidden sm:inline">{t("assistant.newThread")}</span>
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={openDrawer(setHistoryOpen)}
        >
          {t("assistant.history")}
          {historyCount > 0 && (
            <span className="ml-1 text-xs text-muted-foreground">{historyCount}</span>
          )}
        </Button>

        <div className="flex-1" />

        {props.pendingPanel && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={openDrawer(setPendingOpen)}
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
          <span
            className="hidden max-w-[14rem] truncate rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground sm:inline-block"
            title={effectiveModelLabel}
          >
            {effectiveModelLabel}
          </span>
        )}

        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={openDrawer(setSettingsOpen)}
          title={t("assistant.settings.title")}
        >
          <Settings className="h-4 w-4" aria-hidden />
        </Button>
      </div>

      {/* ---- three-pane workbench: history / conversation / context ---- */}
      <div className="flex min-h-0 flex-1">
        <AssistantHistoryPane
          threads={threads}
          activeId={threadId}
          busy={busy}
          onNew={newThread}
          onSelect={(th) => {
            if (busy && th.id !== threadId) return;
            writeLastThread(th.id);
            setThreadId(th.id);
            setError(null);
            setWebSearch(th.webSearch ?? props.webSearchDefault);
          }}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <Conversation session={session} />
          <Composer session={session} webSearchAvailable={props.webSearchAvailable} />
        </div>

        <AssistantContextPane
          modelLabel={effectiveModelLabel}
          hasPending={Boolean(props.pendingPanel)}
          pendingCount={pendingCount}
          onOpenPending={openDrawer(setPendingOpen)}
          onOpenSettings={openDrawer(setSettingsOpen)}
        />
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