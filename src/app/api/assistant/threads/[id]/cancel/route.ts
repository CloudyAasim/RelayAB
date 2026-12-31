/**
 * app/api/assistant/threads/[id]/cancel/route.ts
 *
 *   POST /api/assistant/threads/:id/cancel → stop the running turn
 *
 * Closing a connection no longer stops a turn; this is the explicit stop
 * button. It aborts the turn's own controller, which cancels the upstream call.
 */
import { defineRoute, fail, ok } from "@/lib/http/api";
import { getAssistantThread } from "@/lib/db/assistant";
import { cancelActiveTurn } from "@/lib/assistant/active-turns";

export const dynamic = "force-dynamic";

export const POST = defineRoute({
  auth: "user",
  handler: async ({ params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const thread = await getAssistantThread(me.id, params.id);
    if (!thread) {
      return fail("not_found", "对话不存在", 404);
    }
    const cancelled = cancelActiveTurn(me.id, thread.id);
    return ok({ cancelled });
  },
});