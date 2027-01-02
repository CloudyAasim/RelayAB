"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/components/i18n/I18nProvider";
import { readPretty, writePretty } from "@/lib/assistant/pretty";
import { latestRead } from "@/lib/assistant/latest-read";
import type { AssistantConfig } from "@/lib/assistant/config";
import { announcePendingChanged, onPendingChanged } from "@/lib/assistant/pending-bus";
import type { ArtifactRef } from "@/lib/db/assistant-artifacts";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { useCredentialStore } from "@/lib/assistant/credential-store";
import { useMicrophoneCapture, useVoicePlayback } from "@/lib/voice/use-voice-audio";
import { ApiClientError } from "@/lib/client/api";
import { assistantApi } from "@/features/assistant/api";
import type {
  Attachment,
  ChatMessage,
  EventPayload,
  PendingUpload,
  SecureKeyRequestView,
  Thread,
  TurnSnapshotPayload,
  UserQuestion,
} from "@/features/assistant/types";
const UPLOADABLE = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
  "audio/ogg",
  "video/mp4",
  "video/webm",
  "text/plain",
  "text/markdown",
  "text/csv",
  "text/xml",
  "application/json",
]);

function isUploadable(type: string): boolean {
  return UPLOADABLE.has(type) || type.startsWith("text/");
}

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_UPLOADS = 6;
/** Raw bytes per chunk request; keeps base64 JSON under the reverse proxy cap. */
const UPLOAD_CHUNK_BYTES = 2 * 1024 * 1024;
/** How the size cap is written in a refusal, so it cannot drift from the cap. */
const MAX_UPLOAD_LABEL = `${MAX_UPLOAD_BYTES / 1024 / 1024}MB`;

class AttachmentUploadError extends Error {}

/**
 * Reattaching after a dropped connection.
 *
 * A tab the OS froze or a phone that slept can lose its SSE socket without
 * seeing an abort. The turn keeps going server-side, so the client retries the
 * resume endpoint a few times with a growing gap before admitting defeat.
 */
const MAX_RESUME_ATTEMPTS = 5;
const RESUME_BACKOFF_MS = 600;

/**
 * How quiet a live stream may be before the browser treats it as dead.
 *
 * The server writes a keep-alive comment every 25 seconds, so 40s of silence
 * on a visible, in-flight turn means the socket is gone even though no error
 * arrived. Only then does returning to the tab force a reconnect.
 */
const STALE_STREAM_MS = 40_000;

/**
 * The conversation this browser was last looking at.
 *
 * The chat component unmounts on every navigation, so its `threadId` state is
 * gone when the reader comes back. If the turn finished while they were on
 * another page there is no active turn to reattach to either — without this
 * key the assistant would greet them with a blank new chat as if the
 * conversation had stopped, and the answer would only be found by opening the
 * history drawer. "New chat" clears it so an empty conversation stays empty.
 */
const LAST_THREAD_KEY = "relayab:assistant:lastThread";

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // Storage can be refused (private mode); the history drawer still works.
  }
}

function readLastThread(): string | null {
  return readStorage(LAST_THREAD_KEY);
}

function writeLastThread(id: string | null): void {
  writeStorage(LAST_THREAD_KEY, id);
}

/**
 * File → base64, without blowing the argument limit.
 *
 * `String.fromCharCode(...bytes)` throws on anything megabyte-sized, and a
 * phone photo is megabyte-sized. The chunking is the fix, and the reason is
 * worth remembering the first time a 4 MB screenshot silently fails.
 */
async function uploadAttachmentFile(file: File): Promise<string> {
  const totalChunks = Math.max(1, Math.ceil(file.size / UPLOAD_CHUNK_BYTES));
  let started: { uploadId?: string };
  try {
    started = await assistantApi.attachments.start({
      name: file.name,
      contentType: file.type.toLowerCase().trim(),
      size: file.size,
      totalChunks,
    });
  } catch {
    throw new AttachmentUploadError("start failed");
  }
  const uploadId = started.uploadId;
  if (!uploadId) throw new AttachmentUploadError("missing upload id");

  for (let index = 0; index < totalChunks; index += 1) {
    const chunk = file.slice(index * UPLOAD_CHUNK_BYTES, (index + 1) * UPLOAD_CHUNK_BYTES);
    const data = await toBase64(chunk);
    try {
      await assistantApi.attachments.putChunk(uploadId, { index, data });
    } catch {
      throw new AttachmentUploadError("chunk failed");
    }
  }
  return uploadId;
}

async function toBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** What a small, useful attachment list looks like. */
function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * The seam between a stored tool result's prose and its machine-readable half.
 *
 * Written out here rather than imported from `tools.ts`: that module is server
 * code and importing it would pull the whole tool catalogue — and everything it
 * reaches — into the browser bundle. The two copies have to stay identical, and
 * `assistant-ask-user.test.ts` is what keeps them that way: it reads this
 * source and the server's, and fails if they ever disagree.
 */
const ASK_USER_MARKER = "<!-- ask_user -->";
const SECURE_KEY_MARKER = "<!-- secure_key_request -->";

/**
 * Put the questions back where they belong after a reload.
 *
 * A question lives on an `ask_user` tool row, and the reader expects it on the
 * assistant message that asked it — the row is plumbing. So each one is folded
 * into the assistant message above it, and the tool row itself is dropped:
 * rendering it as well would show the question twice, once answerable and once
 * as a JSON blob in a details panel.
 *
 * A question counts as answered when a user message follows it. That is the
 * same conclusion the live view reaches by holding the id, and it is derived
 * from the transcript rather than from session state, which is the whole point
 * — otherwise a reload would quietly un-answer a question that was answered.
 */
function restoreQuestions(rows: ChatMessage[]): {
  messages: ChatMessage[];
  answered: Set<string>;
} {
  const messages: ChatMessage[] = [];
  const answered = new Set<string>();
  let answeredEverythingAfter = false;

  for (const row of rows) {
    if (row.role === "user") {
      // Any user turn answers whatever question is still open above it.
      answeredEverythingAfter = true;
      messages.push(row);
      continue;
    }
    if (answeredEverythingAfter) {
      const last = messages[messages.length - 1];
      if (last?.question) answered.add(last.id);
      answeredEverythingAfter = false;
    }
    if (row.role === "tool" && row.toolName === "request_secure_key") {
      const at = row.content?.indexOf(SECURE_KEY_MARKER) ?? -1;
      if (at === -1) {
        messages.push(row);
        continue;
      }
      let request: SecureKeyRequestView | null = null;
      try {
        request = JSON.parse(row.content.slice(at + SECURE_KEY_MARKER.length).trim()) as SecureKeyRequestView;
      } catch {
        request = null;
      }
      if (!request?.keyId) {
        messages.push(row);
        continue;
      }
      const last = messages[messages.length - 1];
      if (last && last.role === "assistant") {
        messages[messages.length - 1] = { ...last, secureKey: request };
      } else {
        messages.push({ id: row.id, role: "assistant", content: "", secureKey: request });
      }
      continue;
    }
    if (row.role === "tool" && row.toolName === "ask_user") {
      const at = row.content?.indexOf(ASK_USER_MARKER) ?? -1;
      if (at === -1) {
        messages.push(row);
        continue;
      }
      let question: UserQuestion | null = null;
      try {
        question = JSON.parse(row.content.slice(at + ASK_USER_MARKER.length).trim()) as UserQuestion;
      } catch {
        question = null;
      }
      if (!question?.question) {
        messages.push(row);
        continue;
      }
      const last = messages[messages.length - 1];
      if (last && last.role === "assistant") {
        messages[messages.length - 1] = { ...last, question };
      } else {
        messages.push({ id: row.id, role: "assistant", content: "", question });
      }
      continue;
    }
    messages.push(row);
  }
  return { messages, answered };
}

export interface AssistantChatProps {
  /**
   * The whole configuration, resolved on the server by one rule.
   *
   * It used to arrive as three separate props — "is there a row", "what is the
   * model", "which models exist" — and the client kept the mode and the account
   * model in component state on top. Four copies of one setting, three of them
   * lost on refresh, and the answer depended on whichever copy the request read.
   */
  config: AssistantConfig;
  /** Whether the deployment can search at all (feature on + a backend). */
  webSearchAvailable: boolean;
  /** What the user chose for new conversations. */
  webSearchDefault: boolean;
  settingsPanel: React.ReactNode;
  pendingPanel: React.ReactNode | null;
}

export function useAssistantSession({
  config,
  webSearchAvailable,
  webSearchDefault,
  settingsPanel,
  pendingPanel,
}: AssistantChatProps) {
  const t = useT();
  const router = useRouter();
  const {
    data: credentialState,
    loaded: credentialLoaded,
    refreshing: credentialRefreshing,
    busy: credentialBusy,
    mutate: mutateCredential,
  } = useCredentialStore();

  /**
   * Whether replies are rendered or shown raw. Kept in state as well as
   * localStorage so the change is instant; the stored value is what survives a
   * reload.
   */
  const [pretty, setPretty] = useState(true);

  const [threads, setThreads] = useState<Thread[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  /**
   * This conversation's web-search switch.
   *
   * The server is the authority: the boolean travels with every message and
   * the chat route refuses the tool when it is false. This state is what the
   * composer renders, and it is restored from the thread when one is opened.
   */
  const [webSearch, setWebSearch] = useState(webSearchDefault);
  const [input, setInput] = useState("");
  /** Files picked but not yet sent. The preview chips render from here. */
  const [uploads, setUploads] = useState<PendingUpload[]>([]);
  /** Kept beside the chips so `send` can read the bytes without a second picker. */
  const uploadFilesRef = useRef(new Map<string, File>());
  /**
   * Every object URL this page has created and not yet handed back.
   *
   * A blob URL is pinned to the document until it is revoked, and the whole
   * file behind it with it. Two of the three places that could release one —
   * overflowing the attachment limit, and dropping a chip — never saw the
   * URLs a *sent* attachment used: `send` cleared `uploads` while the local
   * echo kept rendering the picture from that URL until the server's own
   * reference replaced it. So a 25 MB clip sent in a long session stayed
   * resident for as long as the tab was open. Revoking on unmount is late but
   * it is bounded, and it cannot break a preview still on screen.
   */
  const liveObjectUrlsRef = useRef(new Set<string>());
  const [relayKey, setRelayKey] = useState("");
  /**
   * The mode and the account model are **not** state.
   *
   * They were, and that is the bug this replaced: a model chosen in the
   * credential panel was gone on the next refresh, and an empty one was quietly
   * answered with whichever model the server picked first — so the assistant
   * looked configured while nothing about it was saved. Both now come from
   * `config`, which is resolved once, on the server, from the stored row.
   */
  const credentialMode = config.mode;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /**
   * Media from the turn in flight. Cleared when a turn starts: once the turn is
   * over the same files are readable from the stored tool messages, and showing
   * both would double every picture.
   */
  const [liveArtifacts, setLiveArtifacts] = useState<ArtifactRef[]>([]);
  const [pendingCount, setPendingCount] = useState(0);

  const [historyOpen, setHistoryOpenRaw] = useState(false);
  const setHistoryOpen = (open: boolean) => {
    if (open) { setSettingsOpenRaw(false); setPendingOpenRaw(false); }
    setHistoryOpenRaw(open);
  };
  const [settingsOpen, setSettingsOpenRaw] = useState(false);
  const [pendingOpen, setPendingOpenRaw] = useState(false);
  const setSettingsOpen = (open: boolean) => {
    if (open) { setHistoryOpen(false); setPendingOpenRaw(false); }
    setSettingsOpenRaw(open);
  };
  const setPendingOpen = (open: boolean) => {
    if (open) { setHistoryOpen(false); setSettingsOpenRaw(false); }
    setPendingOpenRaw(open);
  };
  /** Voice input is a transcription request in flight, not a separate chat mode. */
  const [voiceBusy, setVoiceBusy] = useState<"transcribing" | null>(null);
  const voiceAnswerRef = useRef("");
  const speakAfterTurnRef = useRef(false);
  const mic = useMicrophoneCapture();
  const playback = useVoicePlayback();
  /**
   * Why the last approval or rejection was refused, held out here so closing
   * the drawer does not take it with it. See `PendingActions` for the whole
   * argument; the short version is that the banner was made to survive the
   * queue emptying, and nobody checked the other way this panel stops being on
   * screen — which is that it does.
   */
  const [pendingDecisionError, setPendingDecisionError] = useState<string | null>(null);
  /**
   * Which questions already have a reply.
   *
   * Held here rather than on the message because the answer is an ordinary next
   * message: the question card has to know it is done without that answer being
   * edited into the question itself, and a reloaded thread has to reach the same
   * conclusion — which it does, because a question with a user message after it
   * is a question that was answered.
   */
  const [answeredQuestionIds, setAnsweredQuestionIds] = useState<Set<string>>(new Set());

  /**
   * Open a drawer after the current gesture has finished.
   *
   * A Radix sheet mounts its full-screen overlay the moment `open` flips, and the
   * click that asked for it is still propagating while that happens. The overlay —
   * and the buttons underneath it — are then in the document under a pointer that
   * has not moved, and the same gesture lands on one of them. Opening the settings
   * drawer did exactly that: the sheet came up and closed again, and the
   * conversation underneath was reset by the "new chat" button the click had
   * reached instead.
   *
   * Deferring by a tick means the gesture has already finished by the time
   * anything is mounted, so there is nothing left to retarget. Every drawer goes
   * through here because the exposure is identical for all three.
   */
  const openDrawer = (setter: (open: boolean) => void) => () => {
    setter(true);
  };

  function copyMessage(id: string, text: string): void {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1500);
    });
  }

  // History management. A conversation belongs to the person reading it, so
  // the drawer offers the two things every chat product offers: give it a name
  // you can find later, and get rid of one you never want to see again.
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Thread | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [threadQuery, setThreadQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  /**
   * The controller for the *connection* to the current turn — not for the turn
   * itself. Aborting this only closes the browser's SSE reader; the turn keeps
   * running on the server and can be resumed. Only the stop button asks the
   * server to cancel the turn.
   */
  const connectionRef = useRef<AbortController | null>(null);
  /** True between mount and unmount; an unmounted reader must not write state. */
  const mountedRef = useRef(false);
  /** The user pressed stop; an aborted read is intentional, not an error. */
  const cancelledRef = useRef(false);
  /** A stale connection was deliberately closed so the consumer reconnects. */
  const reconnectRef = useRef(false);
  /** When the last byte arrived on the current connection. */
  const lastByteAtRef = useRef(0);
  /**
   * The thread this turn created, when it started without one. `threadId` in a
   * closure is the value from the render that began the turn, which is still
   * null on the first message of a conversation, so the settle step needs this.
   */
  const createdThreadRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  /**
   * Escape has to mean "cancel" and not "send PATCH". Unmounting the input
   * while it holds focus can deliver a blur on the way out, so the cancel is
   * recorded and the next commit reads it and does nothing.
   */
  const renameCancelledRef = useRef(false);

  /**
   * The box grows with what you type, up to the cap `max-h-40` sets, and
   * scrolls past it.
   *
   * Not cosmetic. Enter inserts a newline now, so composing anything longer
   * than a sentence means pressing it several times — into a textarea that
   * stays one row tall and scrolls internally, which puts the caret on a line
   * nobody can see. The height is written imperatively because a textarea's
   * height is a property; neither `rows` nor a max-height can derive it from
   * the content.
   *
   * Reset to `auto` first: without that the element can only grow, and clearing
   * a long message leaves a tall empty box behind it.
   */
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [input]);

  /**
   * Hand back every blob URL still outstanding when this page goes away.
   *
   * Deliberately not on send: the local echo renders the picture from that URL
   * until the server's own reference replaces it, so revoking it there would
   * leave a broken image on a turn that had not finished writing.
   */
  useEffect(() => {
    const live = liveObjectUrlsRef.current;
    return () => {
      for (const url of live) URL.revokeObjectURL(url);
      live.clear();
    };
  }, []);

  /**
   * Leaving the page closes the reader, never the turn.
   *
   * The server owns the turn now (`active-turns.ts`); navigating away or
   * closing the tab must not abort it. Coming back reattaches through the
   * thread list's `activeThreadId`, or reads the finished transcript.
   */
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      connectionRef.current?.abort();
    };
  }, []);

  const loadThreads = useCallback(async (): Promise<{
    activeThreadId: string | null;
    ids: string[];
  }> => {
    try {
      const data = await assistantApi.threads.list();
      setThreads(data.threads ?? []);
      return {
        activeThreadId: data.activeThreadId ?? null,
        ids: (data.threads ?? []).map((thread) => thread.id),
      };
    } catch {
      // An empty list and a failed read are different states, and only one of
      // them is the truth. Rewriting to `[]` on a gateway error page or a dropped
      // connection tells the reader their history is empty.
      return { activeThreadId: null, ids: [] };
    }
  }, []);

  /**
   * Read a thread, discarding a reply that is no longer the newest.
   *
   * Three things can start a read for the same turn, and without the sequence
   * guard the first one to be issued can be the last to land — see
   * `latest-read` for why that reads as a truncated answer rather than as a
   * race.
   */
  const transcriptReadRef = useRef(latestRead());
  const loadThread = useCallback(async (id: string) => {
    const token = transcriptReadRef.current.begin();
    try {
      const data = await assistantApi.threads.get(id);
      // A read that has been overtaken is not an error, it is just obsolete.
      if (!transcriptReadRef.current.accept(token)) return;
      const restored = restoreQuestions((data.messages ?? []) as ChatMessage[]);
      setAnsweredQuestionIds(restored.answered);
      setMessages(restored.messages);
      // A thread with no explicit choice (null) follows the user's default,
      // which is also what the server will do on the next turn.
      setWebSearch(data.thread?.webSearch ?? webSearchDefault);
    } catch {
      if (!transcriptReadRef.current.accept(token)) return;
      setError(t("assistant.loadFailed"));
    }
  }, [webSearchDefault]);

  /**
   * Coming back from another app or a locked screen.
   *
   * This used to abort the in-flight turn and reload the transcript — which is
   * exactly why alt-tabbing, opening a fullscreen app, or unlocking the phone
   * stopped the assistant: the abort propagated to `req.signal`, the server
   * cancelled the upstream call, and the screen came back to a half-written
   * answer. A turn now belongs to the server, so there is nothing here to
   * abort on a visibility change.
   *
   * The one repair that is still needed is for a socket the OS froze silently.
   * The server sends a keep-alive every 25 seconds; a busy reader that has
   * heard nothing for STALE_STREAM_MS has therefore lost its connection
   * without receiving an error. Closing that dead socket makes the consumer
   * loop reconnect through the resume endpoint, which replays the snapshot and
   * carries on with live deltas.
   */
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (!connectionRef.current) return;
      // Zero means no response headers yet; there is no stream to judge until
      // the first byte arrives.
      if (!lastByteAtRef.current) return;
      if (Date.now() - lastByteAtRef.current < STALE_STREAM_MS) return;
      reconnectRef.current = true;
      connectionRef.current.abort();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  const loadPendingCount = useCallback(async () => {
    if (!pendingPanel) return;
    try {
      const data = await assistantApi.actions.list("pending");
      setPendingCount(data.actions?.length ?? 0);
    } catch {
      setPendingCount(0);
    }
  }, [pendingPanel]);

  /**
   * Read one turn's SSE stream, following connection drops with a resume.
   *
   * Shared by the POST that starts a turn and the GET that reattaches to one,
   * so both paths parse events, track `done`/`error` and reconnect the same
   * way. Returns what happened rather than throwing: the caller decides
   * whether an interrupted stream deserves an error banner.
   */
  const consumeTurnStream = useCallback(
    async (
      first: Response,
      turnThread: string | null,
    ): Promise<"done" | "error" | "ended" | "interrupted" | "aborted"> => {
      let res: Response | null = first;
      let attempts = 0;

      for (;;) {
        if (!res) {
          if (!turnThread || attempts >= MAX_RESUME_ATTEMPTS) return "interrupted";
          attempts += 1;
          connectionRef.current = null;
          lastByteAtRef.current = 0;
          await new Promise((resolve) => setTimeout(resolve, RESUME_BACKOFF_MS * attempts));
          if (cancelledRef.current || !mountedRef.current) return "aborted";
          const controller = new AbortController();
          connectionRef.current = controller;
          try {
            const next = await assistantApi.threads.stream(turnThread, {
              signal: controller.signal,
            });
            if (next.status === 204) return "ended";
            if (!next.ok || !next.body) return "interrupted";
            lastByteAtRef.current = Date.now();
            res = next;
          } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") {
              if (cancelledRef.current || !mountedRef.current) return "aborted";
              if (reconnectRef.current) {
                reconnectRef.current = false;
                continue;
              }
              return "aborted";
            }
            continue;
          }
        }

        /**
         * Whether the turn said it finished.
         *
         * The stream can end without it — a proxy in front of the app has its
         * own read timeout, and a client that is disconnected mid-turn sees the
         * body simply stop. Without this the conversation just stops, which is
         * indistinguishable from the model deciding it was done.
         */
        let sawDone = false;
        /**
         * Whether the turn already said *why* it stopped, in its own words.
         *
         * The stream ends the same way whether the connection dropped or the
         * turn failed, so the bottom of this loop cannot tell those apart — and
         * the interruption message it falls back to was overwriting the real
         * error every time, replacing "upstream returned 504" with "the
         * connection dropped". The one message that names a cause was being
         * erased by the one that admits there isn't one.
         */
        let sawError = false;

        /** One `data:` frame, or nothing. */
        const handle = (raw: string) => {
          if (!raw.startsWith("data:")) return;
          const data = raw.slice(5).trim();
          if (!data || data === "[DONE]") return;

          let evt: EventPayload;
          try {
            evt = JSON.parse(data) as EventPayload;
          } catch {
            return;
          }

          if (evt.type === "snapshot" && evt.snapshot) {
            // First frame of a resume: everything produced while disconnected.
            // It replaces the placeholder in place when one is already on
            // screen, and appends one when this is a fresh page mount.
            const snap = evt.snapshot;
            voiceAnswerRef.current = snap.content ?? voiceAnswerRef.current;
            setMessages((prev) => {
              const next: ChatMessage = {
                id: "streaming",
                role: "assistant",
                content: snap.content ?? "",
                ...(snap.reasoning ? { reasoning: snap.reasoning } : {}),
                ...(snap.question ? { question: snap.question } : {}),
                ...(snap.secureKey ? { secureKey: snap.secureKey } : {}),
              };
              const at = prev.findIndex((m) => m.id === "streaming");
              if (at >= 0) return prev.map((m, i) => (i === at ? next : m));
              return [...prev, next];
            });
            if (snap.artifacts?.length) setLiveArtifacts(snap.artifacts);
            if (snap.error) {
              sawError = true;
              setError(snap.error);
            }
          } else if (evt.type === "delta" && evt.text) {
            const chunk = evt.text;
            voiceAnswerRef.current += chunk;
            setMessages((prev) =>
              prev.map((m) => (m.id === "streaming" ? { ...m, content: m.content + chunk } : m)),
            );
          } else if (evt.type === "reasoning" && evt.text) {
            // Collected into the streaming message rather than printed as it
            // arrives: it arrives in fragments, and a paragraph that grows under
            // the reader's eyes is harder to read than one that is simply there.
            const chunk = evt.text;
            setMessages((prev) =>
              prev.map((m) => (m.id === "streaming" ? { ...m, reasoning: (m.reasoning ?? "") + chunk } : m)),
            );
          } else if (evt.type === "error" && evt.text) {
            sawError = true;
            setError(evt.text);
          } else if (evt.type === "secureKey" && evt.secureKey) {
            const secureKey = evt.secureKey;
            setMessages((prev) => {
              if (prev.some((m) => m.id === "streaming")) {
                return prev.map((m) => (m.id === "streaming" ? { ...m, secureKey } : m));
              }
              return [...prev, { id: "streaming", role: "assistant", content: "", secureKey }];
            });
          } else if (evt.type === "question" && evt.question) {
            // Lands on the assistant message rather than a banner: it is part of
            // what the assistant said, and it has to stay answerable after a
            // reload — a question in a dismissible banner is a question that
            // gets lost, which is the state this whole path replaced.
            const question = evt.question;
            setMessages((prev) => {
              if (prev.some((m) => m.id === "streaming")) {
                return prev.map((m) => (m.id === "streaming" ? { ...m, question } : m));
              }
              return [...prev, { id: "streaming", role: "assistant", content: "", question }];
            });
          } else if (evt.type === "artifact" && evt.artifacts?.length) {
            // Show it the moment the tool finishes, rather than waiting for the
            // turn to end and the thread to reload.
            setLiveArtifacts((prev) => [...prev, ...evt.artifacts!]);
          } else if (evt.type === "done") {
            sawDone = true;
            if (evt.data?.pendingActions?.length) void loadPendingCount();
            // The badge and the list are two components holding two copies of one
            // number, and this one only ever refreshed its own. Without the second
            // line the count says 3 while the panel under it says 0.
            announcePendingChanged();
          }
        };

        try {
          const reader = res.body!.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            lastByteAtRef.current = Date.now();
            buffer += decoder.decode(value, { stream: true });

            let at = buffer.indexOf("\n\n");
            while (at !== -1) {
              const raw = buffer.slice(0, at).trim();
              buffer = buffer.slice(at + 2);
              at = buffer.indexOf("\n\n");
              handle(raw);
            }
          }
          // Whatever is left has no terminator of its own. Dropping it loses the
          // tail of the answer with nothing on screen to say so — the reader is
          // closed by then, so it is never coming in another chunk.
          handle(buffer.trim());
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") {
            if (cancelledRef.current || !mountedRef.current) return "aborted";
            if (reconnectRef.current) {
              reconnectRef.current = false;
              res = null;
              continue;
            }
            return "aborted";
          }
          // A read error is a dropped socket: the turn is still running on the
          // server, so resume rather than reporting the network failure.
          res = null;
          continue;
        }

        if (sawDone) return "done";
        if (sawError) return "error";
        // Ended without a terminator: proxy timeout or frozen socket. Resume.
        res = null;
      }
    },
    [loadPendingCount],
  );

  /**
   * Reattach to a turn the server is still running.
   *
   * Called when the page mounts and the thread list reports an active turn,
   * which is what happens after navigating away and back, reloading, or
   * returning from another app while a long turn was still working. The
   * snapshot frame replaces the placeholder and live deltas continue on top.
   */
  const attachToActiveTurn = useCallback(
    async (id: string) => {
      cancelledRef.current = false;
      reconnectRef.current = false;
      createdThreadRef.current = id;
      writeLastThread(id);
      lastByteAtRef.current = 0;
      setBusy(true);
      setError(null);
      setLiveArtifacts([]);
      setThreadId(id);
      await loadThread(id);
      if (!mountedRef.current) return;

      const controller = new AbortController();
      connectionRef.current = controller;
      try {
        const res = await assistantApi.threads.stream(id, {
          signal: controller.signal,
        });
        if (res.status === 204) {
          if (mountedRef.current) {
            setBusy(false);
            void loadThread(id);
          }
          return;
        }
        if (!res.ok || !res.body) {
          if (mountedRef.current) {
            setError(t("assistant.loadFailed"));
            setBusy(false);
            void loadThread(id);
          }
          return;
        }
        lastByteAtRef.current = Date.now();
        const outcome = await consumeTurnStream(res, id);
        if (outcome === "interrupted") setError(t("assistant.streamInterrupted"));
      } catch (err) {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          setError(t("common.networkError"));
        }
      } finally {
        connectionRef.current = null;
        if (mountedRef.current) {
          setBusy(false);
          setMessages((prev) =>
            prev.map((m, i) =>
              m.id === "streaming" && i === prev.length - 1 ? { ...m, id: `a-${Date.now()}` } : m,
            ),
          );
          void loadThread(id);
          void loadThreads();
        }
      }
    },
    [consumeTurnStream, loadThread, loadThreads, t],
  );

  useEffect(() => {
    // Read after mount, not during render: the server cannot see localStorage,
    // and rendering one way then switching would flash the wrong form.
    setPretty(readPretty());
  }, []);

  // The badge and the list each keep a copy of the pending count, and a turn
  // only ever refreshed the one that happened to be here. The other half of
  // this page was then showing a number from whenever it was last mounted —
  // which, on a tab left open beside a long conversation, is a long time ago.
  useEffect(() => onPendingChanged(() => void loadPendingCount()), [loadPendingCount]);

  const attachRef = useRef(attachToActiveTurn);
  attachRef.current = attachToActiveTurn;
  useEffect(() => {
    let alive = true;
    void (async () => {
      const { activeThreadId, ids } = await loadThreads();
      if (!alive) return;
      // A turn that survived navigation away from this page is still filling
      // the transcript; open it rather than showing a conversation that looks
      // finished. When it already finished while the reader was elsewhere,
      // reopen the conversation they left instead of an empty new chat.
      if (activeThreadId) {
        writeLastThread(activeThreadId);
        void attachRef.current(activeThreadId);
      } else {
        const saved = readLastThread();
        if (saved && ids.includes(saved)) setThreadId(saved);
        else if (saved) writeLastThread(null);
      }
      void loadPendingCount();
    })();
    return () => {
      alive = false;
    };
  }, [loadThreads, loadPendingCount]);

  /**
   * Load a thread's messages — but never while a turn is in flight.
   *
   * A new conversation has no thread id until the response headers arrive, and
   * the moment one is set this used to load it: mid-stream, with the server
   * holding only the user's message. That overwrote the local transcript, and
   * every later delta then looked for a streaming placeholder that no longer
   * existed, so the answer never appeared at all — only after a reload, which
   * by then could read a complete conversation. It only ever happened on the
   * first message of a conversation, because after that the id is already set
   * and this effect does not re-run.
   */
  useEffect(() => {
    if (busy) return;
    if (threadId) void loadThread(threadId);
    else setMessages([]);
  }, [threadId, busy, loadThread]);

  /**
   * Follow the tail as tokens arrive, but only when the reader is already at it.
   *
   * The position has to be recorded **before** the new content lands. The
   * previous version measured it inside the same effect that was about to grow
   * the element: `scrollHeight - scrollTop - clientHeight < 160`. For a reply
   * shorter than the viewport that is true and it scrolls; the moment a reply is
   * taller than the viewport the distance is already past the threshold, so the
   * condition is false and the view stops following — permanently, for the rest
   * of that reply and every one after it, because the list is now further from
   * the bottom than 160px. Small replies scrolled, long ones did not, which is
   * what made it look intermittent.
   *
   * So the reader's position is tracked on the element's own scroll event — a
   * drag or a keyboard scroll counts, not just the ones React caused — and the
   * growth effect trusts that instead of re-measuring.
   *
   * The scroll is deferred a frame: at effect time the DOM holds the new nodes
   * but may not have laid them out, and `scrollHeight` of an unlaid-out element
   * is the old one.
   */
  const stickToBottom = useRef(true);
  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  }, []);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const frame = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  // As tokens arrive, follow the tail — but only while the reader is at it.
  useEffect(() => {
    if (!stickToBottom.current) return;
    return scrollToBottom();
  }, [messages, scrollToBottom]);

  useEffect(() => {
    // Landing on the assistant page with a thread already loaded: the transcript
    // was fetched before this element existed, so the growth effect never saw it
    // change. Show the newest message, not the oldest.
    stickToBottom.current = true;
    return scrollToBottom();
    // Once, on mount. Re-running it on every message would yank the reader back
    // down mid-scroll, which is the bug the flag above exists to prevent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * "New chat" is a client-side state change; the server creates the thread
   * with the first message (the chat route already does this when no threadId
   * is sent). Creating the row up front instead meant every press of the button
   * left another empty "新对话" in the history, which is exactly the clutter
   * that makes a history list unmanageable.
   *
   * Blocked while a reply is streaming: the in-flight `send()` would still
   * write its result into the thread it started on and stomp the empty state.
   */
  function newThread() {
    if (busy) return;
    mic.cancel();
    playback.stop();
    createdThreadRef.current = null;
    writeLastThread(null);
    // Retire every read still in flight before clearing the transcript. The
    // effect below reaches the `else setMessages([])` branch when there is no
    // threadId, and that branch claims no sequence number — so a `loadThread`
    // for the previous conversation, issued by the `finally` of the turn that
    // just finished, still held the newest token when it landed and wrote its
    // messages over the empty state. The old conversation came back, and
    // nothing afterwards would clear it again. The window is one round trip,
    // which is exactly the window in which someone reaches for "new chat".
    transcriptReadRef.current.begin();
    setThreadId(null);
    setMessages([]);
    setError(null);
    setHistoryOpen(false);
    // A new conversation inherits the user's default rather than carrying the
    // previous conversation's choice forward as a hidden setting.
    setWebSearch(webSearchDefault);
  }

  /**
   * Flip this conversation's search switch.
   *
   * The value also travels with the next message, so a failed PATCH here costs
   * a persisted preference, not the toggle: the turn that follows still uses
   * the state the reader just chose.
   */
  function toggleWebSearch(): void {
    if (!webSearchAvailable || busy) return;
    const next = !webSearch;
    setWebSearch(next);
    if (!threadId) return; // The first turn stores it when it creates the thread.
    void assistantApi.threads.update(threadId, { webSearch: next }).catch(() => {
      // Nothing to repair here: the next turn carries the same boolean.
    });
  }

  function startRename(target: { id: string; title: string }) {
    renameCancelledRef.current = false;
    setRenamingId(target.id);
    setRenameDraft(target.title);
    setHistoryError(null);
  }

  function cancelRename() {
    renameCancelledRef.current = true;
    setRenamingId(null);
  }

  /**
   * The stored title comes back from the server, not from the input: the route
   * trims and caps at 120 characters, so echoing what was typed would let the
   * list and the database disagree.
   */
  async function commitRename(id: string) {
    if (renameCancelledRef.current) {
      renameCancelledRef.current = false;
      return;
    }
    const next = renameDraft.trim();
    setRenamingId(null);
    if (!next) return; // an empty title is not a rename

    try {
      const data = await assistantApi.threads.update(id, { title: next });
      const saved = data.thread.title;
      setThreads((prev) => prev.map((th) => (th.id === id ? { ...th, title: saved } : th)));
    } catch (err) {
      setHistoryError(
        err instanceof ApiClientError
          ? apiErrorMessage(t, err.code, err.message || t("common.failed"))
          : t("common.networkError"),
      );
    }
  }

  function requestRemoveThread(target: Thread) {
    if (deletingId) return;
    setHistoryError(null);
    setDeleteTarget(target);
  }

  function cancelRemoveThread() {
    if (deletingId) return;
    setDeleteTarget(null);
  }

  async function removeThread() {
    const target = deleteTarget;
    if (!target || deletingId) return;
    setHistoryError(null);
    setDeletingId(target.id);
    try {
      await assistantApi.threads.remove(target.id);
      setThreads((prev) => prev.filter((th) => th.id !== target.id));
      // Deleting the conversation on screen leaves nothing to show. Clearing
      // the id here means the next message starts a new thread, instead of
      // sending a stale id and earning a 404 the user did nothing to deserve.
      if (threadId === target.id) {
        setThreadId(null);
        writeLastThread(null);
        setMessages([]);
        setError(null);
      }
      setDeleteTarget(null);
    } catch (err) {
      // Keep the confirmation open with the error in place so the reader can
      // retry or cancel instead of losing the reason with a native dialog.
      setHistoryError(
        err instanceof ApiClientError
          ? apiErrorMessage(t, err.code, err.message || t("common.failed"))
          : t("common.networkError"),
      );
    } finally {
      setDeletingId(null);
    }
  }

  /**
   * Take files from the picker.
   *
   * Refused here, by name, rather than uploaded and then refused: a turn that
   * only fails after the bytes have crossed the network teaches nothing and
   * costs the most when the file is the biggest one.
   */
  function addFiles(list: FileList | null): void {
    if (!list || list.length === 0) return;
    const refused: string[] = [];
    const accepted: PendingUpload[] = [];
    const files = uploadFilesRef.current;

    for (const file of Array.from(list)) {
      const type = file.type.toLowerCase().trim();
      if (!isUploadable(type)) {
        refused.push(
          t("assistant.upload.refusedFile", {
            name: file.name,
            type: type || t("assistant.upload.unknownType"),
          }),
        );
        continue;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        refused.push(t("assistant.upload.tooLarge", { name: file.name, max: MAX_UPLOAD_LABEL }));
        continue;
      }
      const key = `${file.name}:${file.size}:${file.lastModified}`;
      if (files.has(key) || accepted.some((u) => u.key === key)) continue;
      files.set(key, file);
      const previewUrl = URL.createObjectURL(file);
      liveObjectUrlsRef.current.add(previewUrl);
      accepted.push({
        key,
        name: file.name,
        contentType: type,
        size: file.size,
        previewUrl,
      });
    }

    setUploads((prev) => {
      const next = [...prev, ...accepted].slice(0, MAX_UPLOADS);
      // Anything over the limit keeps its row but is dropped, so the chip row
      // and what will actually be sent can never disagree.
      for (const extra of [...prev, ...accepted].slice(MAX_UPLOADS)) {
        files.delete(extra.key);
        URL.revokeObjectURL(extra.previewUrl);
        liveObjectUrlsRef.current.delete(extra.previewUrl);
        refused.push(t("assistant.upload.tooMany", { name: extra.name, max: MAX_UPLOADS }));
      }
      return next;
    });

    setError(
      refused.length
        ? t("assistant.upload.refused", { list: refused.join(t("common.listSeparator")) })
        : null,
    );
  }

  function dropUpload(key: string): void {
    uploadFilesRef.current.delete(key);
    setUploads((prev) => {
      const gone = prev.find((u) => u.key === key);
      if (gone) {
        URL.revokeObjectURL(gone.previewUrl);
        liveObjectUrlsRef.current.delete(gone.previewUrl);
      }
      return prev.filter((u) => u.key !== key);
    });
  }

  /**
   * Whether this turn has somewhere to go.
   *
   * The account path always does — it runs on this deployment as the signed-in
   * user — so it is the stored upstream, not the assistant, that is missing.
   * Gating the composer on `configured` alone told someone with account identity
   * switched on that the assistant was not set up, and the settings drawer they
   * were then sent to had no way to fix it.
   */
  /**
   * Which model is answering, named in the top bar.
   *
   * Depends on the credential: the stored upstream's model on the key path, one
   * of this deployment's on the account path. Showing the stored one either way
   * would make switching credentials look like it changed nothing — and with no
   * upstream stored at all, it would name a model that is not in the call.
   */
  /**
   * What actually answers a turn, named on screen.
   *
   * There is no fallback here, and that is the point. It used to fall back to
   * "whichever the server picked" for the account path, so a conversation could
   * be having its replies written by a model the reader had no way to name.
   * "Which model is this" decides what the answer is worth, so with nothing
   * chosen it says nothing chosen and the composer stays closed.
   */
  const effectiveModelLabel = config.model || t("assistant.unconfiguredModel");

  /**
   * A turn needs a model, on both paths.
   *
   * One rule, from the server, so the button, the request and the route cannot
   * disagree about whether this turn is allowed.
   */
  const canSend = config.ready;
  const missingUpstream = !config.ready;
  /**
   * The account path needs the user's own assistant credential switched on.
   * Without it the first message fails with a 409 that points at another page,
   * which is how a new account concluded the assistant was simply broken. Show
   * the one-click fix here, where the wall is hit, rather than only in the
   * dashboard's key row.
   */
  const accountCredentialBlocked =
    config.mode === "account" &&
    credentialLoaded &&
    // While a fresh read is in flight the snapshot may be from an earlier page
    // or an older account; don't flash a banner that is about to be disproved.
    !credentialRefreshing &&
    !(credentialState.created && credentialState.enabled);

  async function activateCredential(): Promise<void> {
    const action = credentialState.created ? "enable" : "create";
    const ok = await mutateCredential(action);
    if (ok) router.refresh();
  }

  /**
   * Answer a question the assistant asked.
   *
   * The reply goes into the composer and is sent by the ordinary path rather
   * than by a second one, because "the user typed this" and "the user clicked
   * this" must be indistinguishable to everything downstream — the stored
   * transcript, the usage row, and the model itself. A separate route would
   * have been a place for those to drift.
   *
   * The answer is prefixed with the question it answers. A turn that ends on
   * "which price?" leaves the next turn opening on an assistant message whose
   * text is the question — and "210 / 840" as a reply to that is a guess the
   * model has to make about what the numbers mean.
   */
  function answerQuestion(questionId: string, answer: string): void {
    // The composer can be closed (busy, or no model configured); marking the
    // question answered without sending would make the card say "answered"
    // until the next reload brings the same open question back.
    if (busy || !canSend) return;
    setAnsweredQuestionIds((prev) => new Set(prev).add(questionId));
    const message = messages.find((m) => m.id === questionId);
    const asked = message?.question?.question?.trim();
    setInput(asked ? `${asked}\n\n${answer}` : answer);
    // Sent on the next tick so the composer state is committed first — `send`
    // reads `input`, and setting it in the same tick would send the old value.
    queueMicrotask(() => void send());
  }

  async function speakAnswer(raw: string): Promise<void> {
    const text = raw.trim();
    if (!text) return;
    try {
      const data = await assistantApi.voice.speak({
        text: text.slice(0, 20_000),
        ...(config.mode === "key" && relayKey.trim() ? { relayKey: relayKey.trim() } : {}),
      });
      if (!data.audioBase64) {
        setError(t("assistant.voice.speakFailed"));
        return;
      }
      playback.play(data.audioBase64);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? apiErrorMessage(t, err.code, err.message || t("assistant.voice.speakFailed"))
          : t("assistant.voice.speakFailed"),
      );
    }
  }

  async function toggleVoiceInput(): Promise<void> {
    if (busy || voiceBusy || !canSend) return;
    if (mic.recording) {
      const stopped = mic.stop();
      if (!stopped) return;
      if (!stopped.ok) {
        setError(t("assistant.voice.tooShort"));
        return;
      }
      setVoiceBusy("transcribing");
      setError(null);
      try {
        const data = await assistantApi.voice.transcribe({
          audio: stopped.audio.base64,
          ...(config.mode === "key" && relayKey.trim() ? { relayKey: relayKey.trim() } : {}),
        });
        const transcript = data.text?.trim() ?? "";
        if (!transcript) {
          setError(t("assistant.voice.transcribeFailed"));
          return;
        }
        setVoiceBusy(null);
        await send({ text: transcript, voice: true });
      } catch (err) {
        setError(
          err instanceof ApiClientError
            ? apiErrorMessage(t, err.code, err.message || t("assistant.voice.transcribeFailed"))
            : t("common.networkError"),
        );
      } finally {
        setVoiceBusy(null);
      }
      return;
    }
    playback.stop();
    if (!playback.ensure()) {
      setError(t("assistant.voice.unsupported"));
      return;
    }
    const started = await mic.start();
    if (!started.ok) {
      const name = started.error.name;
      setError(
        name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError"
          ? t("assistant.voice.micPermission")
          : name === "NotFoundError" || name === "DevicesNotFoundError"
            ? t("assistant.voice.micNotFound")
            : t("assistant.voice.micDenied", { reason: started.error.message }),
      );
    }
  }

  async function send(override?: { text?: string; voice?: boolean }) {
    const text = (override?.text ?? input).trim();
    const files = uploadFilesRef.current;
    // Capture the File alongside each pending upload before retiring the map:
    // deleting first left `files.get(key)` undefined when the base64 step ran,
    // so every attachment send threw and surfaced as a generic network error.
    const picked = override
      ? []
      : uploads.flatMap((u) => {
          const file = files.get(u.key);
          return file ? [{ ...u, file }] : [];
        });
    // A turn of nothing but a picture is a normal thing to send, so it is
    // allowed; the server fills in what the model should be told about it.
    if ((!text && picked.length === 0) || busy || voiceBusy || !canSend) return;
    setBusy(true);
    setError(null);
    speakAfterTurnRef.current = override?.voice === true;
    voiceAnswerRef.current = "";
    if (!override) {
      setInput("");
      setUploads([]);
      // Retire the sent files, or they stay "already chosen" forever. `addFiles`
      // dedupes against this map, so the same picture chosen twice — "translate
      // this one the other way" — matched its own key and was skipped in silence:
      // no chip appeared, nothing said why, and the send button stayed disabled.
      for (const u of picked) files.delete(u.key);
    }
    setLiveArtifacts([]);

    // The local echo shows the picture from the object URL the chip was using;
    // the server's own reference replaces it when the turn lands.
    const localAttachments: Attachment[] = picked.map((u) => ({
      id: u.key,
      kind: u.contentType.startsWith("image/") ? "image" : u.contentType.startsWith("audio/") ? "audio" : "video",
      contentType: u.contentType,
      url: u.previewUrl,
      bytes: u.size,
      name: u.name,
    }));

    setMessages((prev) => [
      ...prev,
      {
        id: `local-${Date.now()}`,
        role: "user",
        content: text,
        ...(localAttachments.length ? { attachments: localAttachments } : {}),
      },
      { id: "streaming", role: "assistant", content: "" },
    ]);

    cancelledRef.current = false;
    reconnectRef.current = false;
    // A new turn starts fresh; a created-thread id from a previous conversation
    // must not be used to settle this one if its headers never arrive.
    createdThreadRef.current = null;
    const controller = new AbortController();
    connectionRef.current = controller;
    lastByteAtRef.current = 0;

    let finalOutcome: "done" | "error" | "ended" | "interrupted" | "aborted" = "ended";
    try {
      const attachments = await Promise.all(
        picked.map(async (u) => ({
          uploadId: await uploadAttachmentFile(u.file),
          name: u.name,
          contentType: u.contentType,
        })),
      );

      const res = await assistantApi.chat(
        {
          message: text,
          ...(threadId ? { threadId } : {}),
          // Only the secret travels with the turn. Which credential it is, and
          // which model answers, are both read from the stored configuration.
          ...(config.mode === "key" && relayKey.trim() ? { relayKey: relayKey.trim() } : {}),
          ...(attachments.length ? { attachments } : {}),
          // Sent on every turn, not only when it changes: the route stores it
          // on the thread and uses it for this turn.
          webSearch,
        },
        { signal: controller.signal },
      );

      if (!res.ok || !res.body) {
        const errJson = (await res.json().catch(() => null)) as
          | { error?: { code?: string; message?: string } }
          | null;
        setError(
          apiErrorMessage(t, errJson?.error?.code, errJson?.error?.message ?? `HTTP ${res.status}`),
        );
        setMessages((prev) => prev.filter((m) => m.id !== "streaming"));
        return;
      }

      lastByteAtRef.current = Date.now();
      const created = res.headers.get("x-assistant-thread");
      if (created) {
        createdThreadRef.current = created;
        writeLastThread(created);
        setThreadId(created);
      }

      // From here on the reader follows the turn across dropped sockets: a
      // frozen tab or proxy timeout resumes from the server's snapshot instead
      // of freezing the conversation on a half-written answer.
      finalOutcome = await consumeTurnStream(res, created ?? threadId);
      if (finalOutcome === "interrupted") {
        setError(t("assistant.streamInterrupted"));
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        // The transport's own words ("Failed to fetch", "BodyStreamBuffer was
        // aborted") are English and say nothing actionable, so the reader gets
        // the localized summary; the turn's own failures already arrived as
        // `sawError` above and are not routed through here.
        setError(
          err instanceof AttachmentUploadError
            ? t("assistant.upload.failed")
            : t("common.networkError"),
        );
      }
    } finally {
      connectionRef.current = null;
      if (mountedRef.current) {
        setBusy(false);
        setMessages((prev) =>
          prev.map((m, i) =>
            m.id === "streaming" && i === prev.length - 1 ? { ...m, id: `a-${Date.now()}` } : m,
          ),
        );
        // `threadId` here is the value from the render that started this turn, so
        // on the first message of a conversation it is still null even though the
        // response headers named the thread the turn created. Reloading that one
        // is what replaces the streamed transcript with what was actually
        // persisted - including the tool results the stream never carried.
        const settled = createdThreadRef.current ?? threadId;
        if (settled) void loadThread(settled);
        if (speakAfterTurnRef.current) {
          speakAfterTurnRef.current = false;
          if (finalOutcome === "done") void speakAnswer(voiceAnswerRef.current);
        }
        // The history *list* is a separate read from the transcript, and a
        // conversation this turn just created is not in it. Refreshing only the
        // transcript is why a brand new conversation could be opened and used
        // and still not be in the history until the page was reloaded — the list
        // was last read before the thread existed.
        void loadThreads();
      }
    }
  }

  /**
   * Stop means stop.
   *
   * Closing the reader no longer stops the turn (that is what lets navigation
   * and backgrounding leave it alone), so the stop button has to say so
   * explicitly: mark this as intentional, close the local socket, and tell the
   * server to abort the turn's own controller.
   */
  function stopTurn(): void {
    cancelledRef.current = true;
    const id = createdThreadRef.current ?? threadId;
    connectionRef.current?.abort();
    if (id) {
      void assistantApi.threads.cancel(id).catch(() => {
        // Losing the cancel request costs nothing beyond a turn that finishes
        // on its own; the local screen is already idle.
      });
    }
  }

  const currentTitle = threads.find((th) => th.id === threadId)?.title;
  const historyCount = threads.length;
  const suggestions = [
    t("assistant.suggestions.1"),
    t("assistant.suggestions.2"),
    t("assistant.suggestions.3"),
    t("assistant.suggestions.4"),
  ];

  return {
    t,
    config,
    threads,
    threadId,
    messages,
    setThreadId,
    setMessages,
    setThreads,
    setError,
    webSearch,
    setWebSearch,
    input,
    setInput,
    uploads,
    relayKey,
    setRelayKey,
    credentialMode,
    credentialState,
    credentialLoaded,
    credentialRefreshing,
    credentialBusy,
    busy,
    error,
    liveArtifacts,
    pendingCount,
    historyOpen,
    setHistoryOpen,
    settingsOpen,
    setSettingsOpen,
    pendingOpen,
    setPendingOpen,
    voiceBusy,
    mic,
    playback,
    pendingDecisionError,
    setPendingDecisionError,
    answeredQuestionIds,
    pretty,
    setPretty,
    copiedId,
    renamingId,
    renameDraft,
    setRenameDraft,
    deletingId,
    historyError,
    threadQuery,
    setThreadQuery,
    inputRef,
    scrollRef,
    openDrawer,
    copyMessage,
    newThread,
    toggleWebSearch,
    startRename,
    cancelRename,
    commitRename,
    deleteTarget,
    requestRemoveThread,
    cancelRemoveThread,
    removeThread,
    addFiles,
    dropUpload,
    activateCredential,
    answerQuestion,
    speakAnswer,
    toggleVoiceInput,
    send,
    stopTurn,
    onScroll,
    effectiveModelLabel,
    canSend,
    missingUpstream,
    accountCredentialBlocked,
    currentTitle,
    historyCount,
    suggestions,
    humanSize,
    writeLastThread,
  };
}

export type AssistantChatSession = ReturnType<typeof useAssistantSession>;
