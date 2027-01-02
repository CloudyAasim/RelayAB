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
import { AssistantThreadList } from "./AssistantHistoryPane";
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
      {/*
        History drawer for <lg only. On lg+ the inline AssistantHistoryPane
        handles expansion/collapse, so we never stack a drawer on top of it.
      */}
      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="left" className="overflow-y-auto lg:hidden" onCloseAutoFocus={(e) => { e.preventDefault(); }}>
          <SheetHeader>
            <SheetTitle>{t("assistant.history")}</SheetTitle>
          </SheetHeader>
          <div className="mt-4">
            <AssistantThreadList
              session={session}
              webSearchDefault={webSearchDefault}
              onPicked={() => setHistoryOpen(false)}
            />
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
