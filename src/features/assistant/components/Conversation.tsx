"use client";

import { Check, Copy } from "lucide-react";
import { AssistantBody, MediaArtifacts, QuestionCard, ToolResultCard } from "@/app/(user)/dashboard/assistant/MediaArtifacts";
import { SecureKeyCard } from "@/app/(user)/dashboard/assistant/SecureKeyCard";
import type { AssistantChatSession } from "@/features/assistant/hooks/useAssistantSession";

export function Conversation({ session }: { session: AssistantChatSession }) {
  const {
    t,
    messages,
    pretty,
    suggestions,
    setInput,
    inputRef,
    scrollRef,
    onScroll,
    busy,
    liveArtifacts,
    copyMessage,
    copiedId,
    answeredQuestionIds,
    answerQuestion,
    send,
  } = session;

  return (
      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
        {messages.length === 0 ? (
          /* Tighter than it looks: on a short window this block is a quarter of
             the message area, and it is the one thing on screen that is
             decorative. Heading down a size, the gap halved, the cards one row
             of padding shallower. */
          <div className="mx-auto flex h-full w-full max-w-4xl flex-col items-center justify-center gap-4 px-4 text-center">
            {/*
              The heading and nothing else.

              There was a paragraph under it — 「问我这个中转站有什么、怎么用、怎么调，
              也能直接生成图片」 — and the four buttons under *that* say the same
              four things one by one: which models this gateway serves, how to
              call a text model, what to do when a call fails, and a picture to
              draw. A sentence above a list that already says it is a sentence
              the reader reads twice.
            */}
            <h2 className="text-xl font-semibold text-foreground sm:text-2xl">
              {t("assistant.emptyTitle")}
            </h2>
            <div className="grid w-full gap-2 sm:grid-cols-2">
              {suggestions.slice(0, 3).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setInput(s);
                    inputRef.current?.focus();
                  }}
                  className="min-h-11 cursor-pointer rounded-lg border border-border px-3 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-4xl space-y-5 px-3 py-4 sm:px-4 sm:py-6">
            {messages.map((m) =>
              m.role === "tool" ? (
                <ToolResultCard
                  key={m.id}
                  toolName={m.toolName}
                  label={t("assistant.toolResult")}
                  content={m.content}
                  downloadLabel={t("assistant.artifact.download")}
                  expandLabel={t("assistant.expand")}
                  collapseLabel={t("assistant.collapse")}
                  pretty={pretty}
                />
              ) : m.role === "user" ? (
                <div key={m.id} className="flex flex-col items-end gap-2">
                  {m.attachments && m.attachments.length > 0 && (
                    <div className="max-w-[85%]">
                      <MediaArtifacts
                        artifacts={m.attachments.map((a) => ({
                          id: a.id,
                          kind: a.kind,
                          contentType: a.contentType,
                          url: a.url,
                          bytes: a.bytes,
                        }))}
                        downloadLabel={t("assistant.artifact.download")}
                      />
                    </div>
                  )}
                  {m.content && (
                    <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-lg bg-muted px-4 py-2.5 text-sm">
                      {m.content}
                    </div>
                  )}
                  {m.content && (
                    <button
                      type="button"
                      onClick={() => copyMessage(m.id, m.content)}
                      title={t("assistant.copyMessage")}
                      aria-label={t("assistant.copyMessage")}
                      className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      {copiedId === m.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {copiedId === m.id ? t("assistant.copied") : t("assistant.copyMessage")}
                    </button>
                  )}
                </div>
              ) : (
                <div key={m.id} className="flex gap-3">
                  <div
                    aria-hidden
                    className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
                  >
                    AI
                  </div>
                  <div className="min-w-0 flex-1 pt-0.5 text-sm">
                    <AssistantBody
                      text={m.content}
                      reasoning={m.reasoning}
                      thinkingLabel={t("assistant.thinkingBlock")}
                      pretty={pretty}
                      expandLabel={t("assistant.expand")}
                      collapseLabel={t("assistant.collapse")}
                    />
                    {m.content && (
                      <button
                        type="button"
                        onClick={() => copyMessage(m.id, m.content)}
                        title={t("assistant.copyMessage")}
                        aria-label={t("assistant.copyMessage")}
                        className="mt-1.5 flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        {copiedId === m.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {copiedId === m.id ? t("assistant.copied") : t("assistant.copyMessage")}
                      </button>
                    )}
                    {m.secureKey && (
                      <div className="mt-2">
                        <SecureKeyCard
                          request={m.secureKey}
                          onSubmitted={(keyId, label) => {
                            void send({
                              text: t("assistant.secureKey.continueMessage", { label, keyId }),
                            });
                          }}
                        />
                      </div>
                    )}
                    {m.question && (
                      <QuestionCard
                        question={m.question}
                        answered={answeredQuestionIds.has(m.id)}
                        busy={busy}
                        onAnswer={(answer) => answerQuestion(m.id, answer)}
                        labels={{
                          placeholder: t("assistant.question.placeholder"),
                          send: t("assistant.question.send"),
                          answered: t("assistant.question.answered"),
                        }}
                      />
                    )}
                  </div>
                </div>
              ),
            )}
            {/* Artefacts from the turn still streaming. Once the turn ends the
                thread reloads and these are rendered from the stored tool
                messages instead, so this is cleared rather than duplicated. */}
            {busy && <MediaArtifacts artifacts={liveArtifacts} downloadLabel={t("assistant.artifact.download")} />}
          </div>
        )}
      </div>
  );
}
