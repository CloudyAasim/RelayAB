/**
 * src/lib/assistant/turn-stream.ts
 *
 * The SSE connection to a running assistant turn.
 *
 * The turn lives in `active-turns.ts`; this module only turns its events into
 * the `text/event-stream` frames the browser parses. Two routes use it: the
 * POST that starts a turn, and the resume GET that reattaches to one after a
 * page change, reload, or suspended connection.
 *
 * Keeping the connection separate from the turn is the whole fix for "the
 * assistant stops when I switch away": closing this stream (tab hidden, page
 * navigated, phone frozen) unsubscribes and nothing more.
 */
import { activeTurnState, subscribeActiveTurn } from "./active-turns";

/**
 * How often a silent turn says something anyway.
 *
 * Sized against the *smallest* read timeout this app has to survive rather than
 * the largest: nginx defaults to 60s and this deployment is documented to raise
 * it to 600s. A value comfortably under both means the number does not have to
 * be re-tuned whenever the proxy is reconfigured. It is also the liveness the
 * client uses to tell a healthy idle stream from a frozen one.
 */
export const KEEPALIVE_MS = 25_000;

export interface TurnSseOptions {
  /**
   * Send the snapshot immediately. True for a resume (the caller may have
   * missed every delta so far); false for the POST that started the turn,
   * where the client already has its placeholder and where waiting for the
   * first real event preserves the old guarantee that a first chunk means the
   * user's message has been persisted.
   */
  snapshotFirst?: boolean;
  extraHeaders?: Record<string, string>;
}

export function turnSseResponse(threadId: string, opts: TurnSseOptions = {}): Response {
  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let unsubscribe: (() => void) | null = null;
      let keepAlive: ReturnType<typeof setInterval> | null = null;

      const write = (chunk: string): void => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };
      const send = (event: unknown): void => {
        write(`data: ${JSON.stringify(event)}\n\n`);
      };

      const stop = (): void => {
        if (keepAlive) {
          clearInterval(keepAlive);
          keepAlive = null;
        }
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
      };

      const close = (): void => {
        if (closed) return;
        closed = true;
        stop();
        try {
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        } catch {
          // Already cancelled by the client; nothing left to close.
        }
      };

      cleanup = () => {
        closed = true;
        stop();
      };

      const state = activeTurnState(threadId);
      if (!state) {
        close();
        return;
      }

      if (opts.snapshotFirst !== false) {
        send({ type: "snapshot", snapshot: state.snapshot });
      }
      if (state.finished) {
        // A client reconnecting just after the turn ended still gets the last
        // word — including an error the turn reported — rather than a bare 204.
        send({
          type: "done",
          data: {
            pendingActions: state.snapshot.pendingActions,
            cancelled: state.snapshot.cancelled,
            resumed: true,
          },
        });
        close();
        return;
      }

      unsubscribe = subscribeActiveTurn(threadId, (event) => {
        if (event === null) {
          close();
          return;
        }
        send(event);
      });
      if (!unsubscribe) {
        // Finished and swept between the snapshot read and the subscribe.
        send({
          type: "done",
          data: {
            pendingActions: state.snapshot.pendingActions,
            cancelled: state.snapshot.cancelled,
            resumed: true,
          },
        });
        close();
        return;
      }

      keepAlive = setInterval(() => {
        write(": keep-alive\n\n");
      }, KEEPALIVE_MS);
    },
    cancel() {
      // The browser is gone; the turn keeps running server-side.
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      ...(opts.extraHeaders ?? {}),
    },
  });
}
