"use client";

import { ArrowUp, Globe, Mic, Paperclip, Square, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { AssistantChatSession } from "@/features/assistant/hooks/useAssistantSession";

export function Composer({
  session,
  webSearchAvailable,
}: {
  session: AssistantChatSession;
  webSearchAvailable: boolean;
}) {
  const {
    t,
    error,
    accountCredentialBlocked,
    credentialState,
    credentialBusy,
    activateCredential,
    missingUpstream,
    openDrawer,
    setSettingsOpen,
    pendingCount,
    uploads,
    dropUpload,
    mic,
    voiceBusy,
    toggleWebSearch,
    webSearch,
    busy,
    toggleVoiceInput,
    canSend,
    input,
    setInput,
    inputRef,
    send,
    stopTurn,
    currentTitle,
    addFiles,
    humanSize,
  } = session;

  return (
    <>
      {/* ---- composer: one rounded box, send button inside it ---- */}
      <div className="shrink-0 bg-background pb-2">
        <div className="mx-auto w-full max-w-4xl">
          {error && (
            <pre role="alert" className="mb-2 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-md border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">
              {error}
            </pre>
          )}

          {accountCredentialBlocked && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning-foreground dark:text-warning">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{t("dashboard.assistantKey.promptTitle")}</p>
                <p className="mt-0.5 text-xs">
                  {credentialState.created
                    ? t("assistant.credential.chatBannerOff")
                    : t("assistant.credential.chatBannerMissing")}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={credentialBusy !== null}
                  onClick={() => void activateCredential()}
                >
                  {credentialBusy === "create"
                    ? t("assistant.credential.creating")
                    : credentialBusy === "enable"
                      ? t("assistant.credential.enabling")
                      : credentialState.created
                        ? t("assistant.credential.enableNow")
                        : t("dashboard.assistantKey.promptAction")}
                </Button>
                <a
                  href="/dashboard#assistant-key"
                  className="text-xs underline underline-offset-2"
                >
                  {t("assistant.credential.viewKeyList")}
                </a>
              </div>
            </div>
          )}

          {missingUpstream && (
            <p role="alert" className="mb-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">
              {t("assistant.notConfigured")}{" "}
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={openDrawer(setSettingsOpen)}
              >
                {t("assistant.openSettings")}
              </button>
            </p>
          )}

          {pendingCount > 0 && (
            <p className="mb-2 text-xs text-muted-foreground">{t("assistant.pendingAction")}</p>
          )}

          {uploads.length > 0 && (
            <div className="flex flex-wrap gap-2 pb-2">
              {uploads.map((u) => (
                <div
                  key={u.key}
                  className="flex max-w-[16rem] items-center gap-2 rounded-lg border border-border bg-muted/40 py-1 pl-1.5 pr-1 text-xs"
                >
                  {u.contentType.startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a local
                    // object URL for a chip the user is about to send.
                    <img src={u.previewUrl} alt="" className="h-9 w-9 shrink-0 rounded object-cover" />
                  ) : (
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-muted text-xs uppercase">
                      {u.contentType.split("/")[1] ?? "?"}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-foreground">{u.name}</span>
                    <span className="text-muted-foreground">{humanSize(u.size)}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => dropUpload(u.key)}
                    aria-label={t("assistant.upload.remove", { name: u.name })}
                    className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {(mic.recording || voiceBusy) && (
            <p className="mb-2 px-1 text-xs text-muted-foreground">
              {mic.recording
                ? t("assistant.voice.recording", { seconds: String(mic.elapsed) })
                : t("assistant.voice.transcribing")}
            </p>
          )}

          <div className="flex items-end gap-2 rounded-lg border border-input bg-background p-2 focus-within:border-ring focus-within:ring-1 focus-within:ring-ring">
            <label
              className="mb-0.5 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:h-9 sm:w-9"
              title={t("assistant.attach.hint")}
            >
              <Paperclip className="h-4 w-4" aria-hidden />
              <span className="sr-only">{t("assistant.attach.hint")}</span>
              <input
                type="file"
                multiple
                accept="image/*,audio/*,video/mp4,video/webm,text/*,application/json,.md,.txt,.csv,.json,.xml,.yaml,.yml"
                className="sr-only"
                onChange={(e) => {
                  addFiles(e.target.files);
                  // Reset so picking the same file twice in a row still fires.
                  e.target.value = "";
                }}
              />
            </label>
            {/*
              Web search, next to the paperclip, where every chat client puts
              it. A button with `aria-pressed` rather than a checkbox because
              the state is "this conversation searches" — a switch, not a
              setting buried in a panel.
            */}
            <button
              type="button"
              onClick={toggleWebSearch}
              aria-pressed={webSearch}
              aria-label={webSearch ? t("assistant.webSearch.on") : t("assistant.webSearch.off")}
              title={
                !webSearchAvailable
                  ? t("assistant.webSearch.unavailable")
                  : webSearch
                    ? t("assistant.webSearch.onHint")
                    : t("assistant.webSearch.offHint")
              }
              disabled={!webSearchAvailable || busy}
              className={`mb-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-md transition-colors sm:h-9 sm:w-9 ${
                webSearch && webSearchAvailable
                  ? "bg-primary/10 text-primary hover:bg-primary/15"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              } disabled:cursor-not-allowed disabled:opacity-40`}
            >
              <Globe className="h-4 w-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => void toggleVoiceInput()}
              disabled={busy || voiceBusy !== null || !canSend}
              aria-label={mic.recording ? t("assistant.voice.stop") : t("assistant.voice.start")}
              title={mic.recording ? t("assistant.voice.stopHint") : t("assistant.voice.startHint")}
              className={`mb-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-md transition-colors sm:h-9 sm:w-9 ${
                mic.recording
                  ? "bg-destructive/15 text-destructive hover:bg-destructive/20"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              } disabled:cursor-not-allowed disabled:opacity-40`}
            >
              <Mic className="h-4 w-4" aria-hidden />
            </button>
            <textarea
              id="assistant-input"
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                // Enter sends and Shift+Enter inserts a newline. The
                // placeholder says the same thing, so this handler and that
                // string have to move together — a hint describing a key that
                // does the opposite is worse than no hint.
                //
                // `isComposing` guards the IME case: while a candidate is being
                // assembled Enter belongs to the input method, and sending on
                // it would ship half-finished text.
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
              rows={1}
              placeholder={
                uploads.length > 0
                  ? t("assistant.placeholderHint.withFiles")
                  : t("assistant.placeholderHint")
              }
              className="max-h-40 min-h-11 flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none sm:min-h-9"
            />
            {busy ? (
              <Button
                size="icon"
                variant="ghost"
                onClick={stopTurn}
                // A square with no name is a square to a screen reader. The
                // dictionary already had the word for it.
                aria-label={t("assistant.stop")}
              >
                <Square className="h-4 w-4 fill-current" aria-hidden />
              </Button>
            ) : (
              <Button
                size="icon"
                onClick={() => void send()}
                disabled={(!input.trim() && uploads.length === 0) || !canSend || mic.recording || voiceBusy !== null}
                aria-label={t("assistant.send")}
              >
                <ArrowUp className="h-4 w-4" aria-hidden />
              </Button>
            )}
          </div>

          {/*
            Which conversation this is — and nothing else.

            The line used to hold the keyboard shortcut when there was no
            conversation yet, and the placeholder said the same thing at the
            same time: one instruction, said twice, forty pixels apart. The
            shortcut lives in the placeholder now, and this line says what it
            is for. It is drawn only when there is a name to draw, so a new
            conversation does not carry an empty line.
          */}
          {currentTitle && (
            <p
              className="mt-1.5 truncate px-3 text-center text-xs text-muted-foreground"
              title={currentTitle}
            >
              {currentTitle}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
