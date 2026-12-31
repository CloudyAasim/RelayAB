/**
 * app/api/assistant/threads/[id]/stream/route.ts
 *
 *   GET /api/assistant/threads/:id/stream → reattach to a running turn
 *
 * 204 means there is no live turn for this thread; the caller reads the stored
 * transcript instead. A live turn is an SSE stream (snapshot first, deltas next).
 */
import { defineRoute, fail } from "@/lib/http/api";
import { getAssistantThread } from "@/lib/db/assistant";
import { activeTurnState } from "@/lib/assistant/active-turns";
import { turnSseResponse } from "@/lib/assistant/turn-stream";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "user",
  handler: async ({ params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const thread = await getAssistantThread(me.id, params.id);
    if (!thread) {
      return fail("not_found", "对话不存在", 404);
    }
    const state = activeTurnState(thread.id, me.id);
    if (!state) {
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    }
    return turnSseResponse(thread.id, { snapshotFirst: true });
  },
});