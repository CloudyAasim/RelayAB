/**
 * app/api/assistant/threads/[id]/stream/route.ts
 *
 *   GET /api/assistant/threads/:id/stream   → reattach to a running turn
 *
 * The POST that starts a turn is not the only connection a turn can have. A
 * page change, a reload, a phone locking its screen and a browser evicting a
 * background tab all close the original fetch while the turn keeps running on
 * the server. This endpoint opens a new SSE stream to that same turn: the first
 * frame is a snapshot of everything produced so far, and the live deltas follow.
 *
 * 204 means the server has no turn for this thread (never started, or already
 * finished and swept). The caller then reads the stored transcript instead.
 */
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getAssistantThread } from "@/lib/db/assistant";
import { activeTurnState } from "@/lib/assistant/active-turns";
import { turnSseResponse } from "@/lib/assistant/turn-stream";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.json(
      { ok: false, error: { code: "unauthenticated", message: "Login required" } },
      { status: 401 },
    );
  }
  const { id } = await context.params;
  const thread = await getAssistantThread(me.id, id);
  if (!thread) {
    return NextResponse.json(
      { ok: false, error: { code: "not_found", message: "对话不存在" } },
      { status: 404 },
    );
  }
  const state = activeTurnState(thread.id, me.id);
  if (!state) {
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }
  return turnSseResponse(thread.id, { snapshotFirst: true });
}
