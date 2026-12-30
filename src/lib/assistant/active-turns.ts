/**
 * src/lib/assistant/active-turns.ts
 *
 * Turns that outlive the request that started them.
 *
 * A turn is long — minutes of model output and tool calls — and it used to be
 * tied to one HTTP connection: the route passed `req.signal` into the turn loop
 * and the browser's visibility handler aborted the fetch on returning from the
 * background. So switching tabs, minimising the window, going fullscreen in
 * another app, or navigating to another page inside the console could stop the
 * assistant mid-answer. The turn was not "paused"; it was cancelled, and coming
 * back showed a truncated transcript and an enabled send button.
 *
 * The fix is to give a running turn an owner that is not a connection. The
 * turn registers here, the SSE streams (the original POST and any resume GET)
 * subscribe, and a client disconnecting only removes its subscription. State
 * accumulates into a snapshot so a client that reconnects — after a reload, a
 * route change, a frozen phone tab — gets the full current answer immediately
 * and then live deltas on top of it.
 *
 * The registry is process-local because the deployment is one Node process
 * (`next start`). It is hung off `globalThis` so a hot reload in development
 * does not orphan a turn that is still running.
 */
import type { ChatEvent } from "./chat";
import type { ArtifactRef } from "../db/assistant-artifacts";
import type { SecureKeyRequest, UserQuestion } from "./tools";

export interface ActiveTurnSnapshot {
  threadId: string;
  startedAt: number;
  content: string;
  reasoning: string;
  tools: Array<{ toolName: string; args: string }>;
  artifacts: ArtifactRef[];
  question?: UserQuestion;
  secureKey?: SecureKeyRequest;
  error: string | null;
  done: boolean;
  pendingActions: string[];
  cancelled: boolean;
}

export type TurnStreamEvent =
  | ChatEvent
  | { type: "snapshot"; snapshot: ActiveTurnSnapshot };

export type TurnListener = (event: TurnStreamEvent | null) => void;

export interface ActiveTurnHandle {
  threadId: string;
  signal: AbortSignal;
}

interface ActiveTurn {
  userId: string;
  snapshot: ActiveTurnSnapshot;
  controller: AbortController;
  listeners: Set<TurnListener>;
  finishedAt: number | null;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
}

const GLOBAL_KEY = "__relayabAssistantActiveTurns";
/**
 * How long a finished turn stays readable.
 *
 * Long enough for a client that lost its connection just before the end to
 * reconnect and receive the final snapshot (including an error the turn
 * reported), short enough that memory is bounded by turns in flight rather
 * than by every turn ever run.
 */
export const TURN_RETENTION_MS = 60_000;

function registry(): Map<string, ActiveTurn> {
  const root = globalThis as unknown as Record<string, unknown>;
  const existing = root[GLOBAL_KEY];
  if (existing instanceof Map) return existing as Map<string, ActiveTurn>;
  const created = new Map<string, ActiveTurn>();
  root[GLOBAL_KEY] = created;
  return created;
}

function cloneSnapshot(snapshot: ActiveTurnSnapshot): ActiveTurnSnapshot {
  return {
    ...snapshot,
    tools: snapshot.tools.map((tool) => ({ ...tool })),
    artifacts: snapshot.artifacts.map((artifact) => ({ ...artifact })),
    pendingActions: [...snapshot.pendingActions],
    ...(snapshot.question
      ? {
          question: {
            ...snapshot.question,
            ...(snapshot.question.options ? { options: [...snapshot.question.options] } : {}),
          },
        }
      : {}),
    ...(snapshot.secureKey ? { secureKey: { ...snapshot.secureKey } } : {}),
  };
}

function applyEvent(snapshot: ActiveTurnSnapshot, event: ChatEvent): void {
  switch (event.type) {
    case "delta":
      snapshot.content += event.text ?? "";
      break;
    case "reasoning":
      snapshot.reasoning += event.text ?? "";
      break;
    case "tool":
      snapshot.tools.push({ toolName: event.toolName ?? "", args: event.text ?? "" });
      break;
    case "artifact":
      if (event.artifacts?.length) snapshot.artifacts.push(...event.artifacts);
      break;
    case "question":
      if (event.question) snapshot.question = event.question;
      break;
    case "secureKey":
      if (event.secureKey) snapshot.secureKey = event.secureKey;
      break;
    case "error":
      snapshot.error = event.text ?? snapshot.error;
      break;
    case "done": {
      snapshot.done = true;
      const data = event.data as
        | { pendingActions?: string[]; cancelled?: boolean }
        | undefined;
      if (Array.isArray(data?.pendingActions)) snapshot.pendingActions = data.pendingActions;
      if (data?.cancelled) snapshot.cancelled = true;
      break;
    }
    default:
      break;
  }
}

/**
 * Register a turn for a user and a thread.
 *
 * One live turn per account: the composer disables sending while busy, so a
 * second request from the same account is either a second tab or a race, and
 * letting both run would interleave two writers into one transcript. Returns
 * `null` instead of throwing so the route can answer 409 with a code a client
 * can act on.
 */
export function beginActiveTurn(args: { userId: string; threadId: string }): ActiveTurnHandle | null {
  const turns = registry();
  const now = Date.now();
  for (const turn of turns.values()) {
    if (turn.finishedAt !== null) continue;
    if (turn.userId === args.userId || turn.snapshot.threadId === args.threadId) return null;
  }
  const controller = new AbortController();
  const turn: ActiveTurn = {
    userId: args.userId,
    snapshot: {
      threadId: args.threadId,
      startedAt: now,
      content: "",
      reasoning: "",
      tools: [],
      artifacts: [],
      error: null,
      done: false,
      pendingActions: [],
      cancelled: false,
    },
    controller,
    listeners: new Set(),
    finishedAt: null,
    cleanupTimer: null,
  };
  turns.set(args.threadId, turn);
  return { threadId: args.threadId, signal: controller.signal };
}

/** Record one event and fan it out to every attached connection. */
export function emitActiveTurn(threadId: string, event: ChatEvent): void {
  const turn = registry().get(threadId);
  if (!turn || turn.finishedAt !== null) return;
  applyEvent(turn.snapshot, event);
  for (const listener of [...turn.listeners]) {
    try {
      listener(event);
    } catch {
      // One broken connection must not stop the turn or the other listeners.
    }
  }
}

/** Mark a turn complete, notify listeners to close, and schedule cleanup. */
export function finishActiveTurn(threadId: string): void {
  const turns = registry();
  const turn = turns.get(threadId);
  if (!turn || turn.finishedAt !== null) return;
  turn.snapshot.done = true;
  turn.finishedAt = Date.now();
  for (const listener of [...turn.listeners]) {
    try {
      listener(null);
    } catch {
      // Ignore a listener that already went away.
    }
  }
  turn.listeners.clear();
  turn.cleanupTimer = setTimeout(() => {
    const current = turns.get(threadId);
    if (current === turn) turns.delete(threadId);
  }, TURN_RETENTION_MS);
  // Node's timer keeps the process alive otherwise; the browser build never
  // reaches this module, so the optional call is safe on both.
  (turn.cleanupTimer as unknown as { unref?: () => void }).unref?.();
}

/**
 * Stop a turn because the user pressed stop.
 *
 * This is the only path that aborts the turn's own signal. A client closing a
 * connection (page switch, tab backgrounded, reload) must never call it.
 */
export function cancelActiveTurn(userId: string, threadId: string): boolean {
  const turn = registry().get(threadId);
  if (!turn || turn.userId !== userId || turn.finishedAt !== null) return false;
  turn.snapshot.cancelled = true;
  turn.controller.abort();
  return true;
}

export function isTurnCancelled(threadId: string): boolean {
  return registry().get(threadId)?.snapshot.cancelled === true;
}

/** The snapshot plus whether the turn has already ended. */
export function activeTurnState(
  threadId: string,
  userId?: string,
): { snapshot: ActiveTurnSnapshot; finished: boolean } | null {
  const turn = registry().get(threadId);
  if (!turn) return null;
  if (userId !== undefined && turn.userId !== userId) return null;
  return { snapshot: cloneSnapshot(turn.snapshot), finished: turn.finishedAt !== null };
}

/** The live turn a user has running, if any — used when a page remounts. */
export function findActiveThreadForUser(userId: string): string | null {
  for (const [threadId, turn] of registry()) {
    if (turn.userId !== userId) continue;
    if (turn.finishedAt === null && !turn.snapshot.done) return threadId;
  }
  return null;
}

/**
 * Attach a listener to a turn. Returns the unsubscribe, or null when no turn
 * exists for the thread.
 */
export function subscribeActiveTurn(threadId: string, listener: TurnListener): (() => void) | null {
  const turn = registry().get(threadId);
  if (!turn) return null;
  turn.listeners.add(listener);
  return () => {
    turn.listeners.delete(listener);
  };
}

/** Test-only: drop all in-flight turns and timers. */
export function __resetActiveTurnsForTest(): void {
  const turns = registry();
  for (const turn of turns.values()) {
    if (turn.cleanupTimer) clearTimeout(turn.cleanupTimer);
    turn.controller.abort();
  }
  turns.clear();
}
