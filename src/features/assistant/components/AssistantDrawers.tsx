"use client";

import { useId } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { InfoHint } from "@/components/ui/InfoHint";
import { Switch } from "@/components/ui/Switch";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/Sheet";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { useT } from "@/components/i18n/I18nProvider";
import { PendingErrorProvider } from "@/app/(user)/dashboard/assistant/PendingActions";
import { writePretty } from "@/lib/assistant/pretty";
import type { AssistantChatSession } from "@/features/assistant/hooks/useAssistantSession";

function PerTurnKeyField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useT();
  const id = `${useId()}-per-turn-key`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-foreground">
        {t("assistant.credential.keyLabel")}
      </label>
      <input
        id={id}
        type="password"
        autoComplete="off"
        placeholder="sk-relay-..."
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
      />
      <p className="text-xs text-muted-foreground">{t("assistant.credential.keyHint")}</p>
    </div>
  );
}

export function AssistantDrawers({
  session,
  settingsPanel,
  pendingPanel,
  webSearchDefault,
}: {
  session: AssistantChatSession;
  settingsPanel: React.ReactNode;
  pendingPanel: React.ReactNode | null;
  webSearchDefault: boolean;
}) {
  const {
    t,
    historyOpen,
    setHistoryOpen,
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
    deleteTarget,
    requestRemoveThread,
    cancelRemoveThread,
    removeThread,
    deletingId,
    settingsOpen,
    setSettingsOpen,
    pretty,
    setPretty,
    credentialMode,
    relayKey,
    setRelayKey,
    pendingOpen,
    setPendingOpen,
    pendingDecisionError,
    setPendingDecisionError,
  } = session;

  return (
    <>
      {/* ---- drawers ---- */}
      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="left" className="overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{t("assistant.history")}</SheetTitle>
          </SheetHeader>
          {/* The new-chat button is an action, the rows below it are a list.
              At space-y-1 they read as one block, and a 28px row with a 4px gap
              is below the comfortable target for a tappable row. */}
          <div className="mt-4 space-y-1.5">
            <Button
              variant="outline"
              className="mb-2 w-full justify-start"
              onClick={newThread}
              disabled={busy}
            >
              <Plus className="mr-1.5 h-4 w-4" aria-hidden />
              {t("assistant.newThread")}
            </Button>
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
            {(threadQuery.trim()
                ? threads.filter((th) =>
                    th.title.toLowerCase().includes(threadQuery.trim().toLowerCase()),
                  )
                : threads
              ).length === 0 && (
                <p className="px-1 py-3 text-sm text-muted-foreground">{t("assistant.noHistory")}</p>
              )}
            <div className="space-y-1">
            {(threadQuery.trim()
              ? threads.filter((th) =>
                  th.title.toLowerCase().includes(threadQuery.trim().toLowerCase()),
                )
              : threads
            ).map((th) => {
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
                      // eslint-disable-next-line jsx-a11y/no-autofocus -- the row it
                      // replaces is one click away and the caret belongs in the title.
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
                          // Escape means "cancel here", so it must not also close
                          // the drawer the input lives in.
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
                        // Switching away mid-turn would show one thread while
                        // the stream writes into another; wait for the turn or
                        // stop it first.
                        if (busy && th.id !== threadId) return;
                        writeLastThread(th.id);
                        setThreadId(th.id);
                        setHistoryOpen(false);
                        // The clear `newThread` and `removeThread` both do.
                        setError(null);
                        // Show the conversation's own choice immediately; the
                        // transcript read that follows confirms it.
                        setWebSearch(th.webSearch ?? webSearchDefault);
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
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => requestRemoveThread(th)}
                        disabled={deletingId === th.id}
                        aria-label={t("assistant.deleteThread")}
                        title={t("assistant.deleteThread")}
                        className="shrink-0 rounded p-2 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              );
            })}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={settingsOpen} onOpenChange={setSettingsOpen}>
        <SheetContent side="right" className="overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-1.5">
              {t("assistant.settings.title")}
              <InfoHint text={t("assistant.settings.desc")} />
            </SheetTitle>
            {/* Kept for the dialog's accessible name, not for reading. */}
            <SheetDescription className="sr-only">
              {t("assistant.settings.desc")}
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-4">
            {/* Whether a reply is rendered or shown raw. A display choice, so
                it lives with the other things you can change about how this
                screen looks rather than with the model configuration. */}
            <div className="rounded-lg border border-border p-3">
              <label
                htmlFor="assistant-pretty"
                className="flex cursor-pointer items-start gap-2.5"
              >
                {/*
                  A switch, not a checkbox: this says "the answers are
                  rendered", and a box in a panel of settings does not say that.
                */}
                <Switch
                  id="assistant-pretty"
                  className="mt-0.5"
                  checked={pretty}
                  onCheckedChange={(checked) => {
                    setPretty(checked);
                    writePretty(checked);
                  }}
                />
                <span className="flex items-center gap-1.5">
                  <span className="text-sm font-medium text-foreground">
                    {t("assistant.pretty.switch")}
                  </span>
                  <InfoHint text={t("assistant.pretty.hint")} />
                </span>
              </label>
            </div>

            {/*
              The credential first, and the upstream only on the key path.

              These were one list, and the order was backwards: the choice came
              first and the address and key came below it, so a reader who chose
              the account path was then asked for a key anyway — three lines under
              a line that says none is needed. The key path still has to be
              configured; the account path has an upstream by construction, this
              deployment, and asking for its address and key was asking for the
              one thing it does not use.
            */}
            {/*
              One configuration, one place.

              The drawer used to hold the mode switch, an account-path model
              dropdown and — only on the key path — the settings form, which is
              three controls for two settings, two of them unsaved. It is now a
              single form that decides the mode and shows only that mode's
              fields, and the chat is told which model is answering rather than
              being able to change it.
            */}
            <section className="space-y-2">
              {/*
                No heading of its own.

                It said 「助手设置」 — the same four characters as the drawer's
                title, twenty lines above it — and under it a sentence about
                the changes being stored. The form below names itself: the
                first thing in it is a legend that says which way the assistant
                calls, and every field after that has a label. The one thing
                the form cannot show is that a change is kept, so that moved up
                to the drawer's own description, where it is said once.
              */}
              {settingsPanel}
            </section>

            {/*
              The per-turn relay key, and the whole section with it.

              Only the input used to be conditional, so on the account path this
              left a heading and a paragraph about "which identity the tools
              should use" standing over nothing — a question the mode switch
              above already answers, re-asked in the same drawer. Gating the
              section rather than the field is the fix: on the account path there
              is no such key, so there is nothing here to say.
            */}
            {credentialMode === "key" && (
              <section className="space-y-2">
                <header>
                  <h3 className="text-sm font-medium text-foreground">
                    {t("assistant.credential.perTurnTitle")}
                  </h3>
                  {/*
                    No description here.

                    It said 「只对下一次请求有效，不会保存。想随时撤销访问，删掉
                    这把密钥就行」 — and the field's own hint underneath says the
                    same thing: valid for one request, never stored, delete it
                    to revoke. The field's hint is the one next to the field
                    it is about.
                  */}
                </header>
                <PerTurnKeyField value={relayKey} onChange={setRelayKey} />
              </section>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {pendingPanel && (
        <PendingErrorProvider error={pendingDecisionError} onError={setPendingDecisionError}>
          <Sheet open={pendingOpen} onOpenChange={setPendingOpen}>
            <SheetContent side="right" className="overflow-y-auto" aria-describedby={undefined}>
              <SheetHeader>
                <SheetTitle>{t("actions.title")}</SheetTitle>
              </SheetHeader>
              <div className="mt-4 space-y-3">{pendingPanel}</div>
            </SheetContent>
          </Sheet>
        </PendingErrorProvider>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) cancelRemoveThread();
        }}
        title={t("assistant.deleteThread")}
        description={
          deleteTarget
            ? t("assistant.confirmDeleteThread", { title: deleteTarget.title })
            : undefined
        }
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        destructive
        busy={deletingId !== null}
        error={historyError}
        onConfirm={removeThread}
      />
    </>
  );
}
