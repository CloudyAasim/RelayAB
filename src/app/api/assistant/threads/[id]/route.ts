/**
 * app/api/assistant/threads/[id]/route.ts
 *
 *   GET    /api/assistant/threads/:id   → the conversation
 *   PATCH  /api/assistant/threads/:id   → rename / toggle web search
 *   DELETE /api/assistant/threads/:id   → delete (messages cascade)
 */
import { defineRoute, fail, ok } from "@/lib/http/api";
import { AssistantThreadPatchSchema } from "@/lib/api/contracts/assistant";
import {
  deleteAssistantThread,
  getAssistantThread,
  listAssistantMessages,
  renameAssistantThread,
  setAssistantThreadWebSearch,
} from "@/lib/db/assistant";
import { cancelActiveTurn } from "@/lib/assistant/active-turns";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "user",
  handler: async ({ params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const thread = await getAssistantThread(me.id, params.id);
    if (!thread) {
      return fail("not_found", "对话不存在", 404);
    }
    const messages = await listAssistantMessages(thread.id);
    return ok({ thread, messages });
  },
});

export const PATCH = defineRoute({
  auth: "user",
  handler: async ({ req, params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);

    // Keep the legacy bad_request wording for both malformed JSON and an
    // invalid patch; the client treats both as a rejected edit.
    const parsed = AssistantThreadPatchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail("bad_request", "请求内容不合法", 400);
    }

    let thread = await getAssistantThread(me.id, params.id);
    if (!thread) {
      return fail("not_found", "对话不存在", 404);
    }
    if (parsed.data.title !== undefined) {
      const renamed = await renameAssistantThread(me.id, params.id, parsed.data.title);
      if (!renamed) {
        return fail("not_found", "对话不存在", 404);
      }
      thread = renamed;
    }
    if (parsed.data.webSearch !== undefined) {
      const updated = await setAssistantThreadWebSearch(me.id, params.id, parsed.data.webSearch);
      if (!updated) {
        return fail("not_found", "对话不存在", 404);
      }
      thread = updated;
    }
    return ok({ thread });
  },
});

export const DELETE = defineRoute({
  auth: "user",
  handler: async ({ params, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    // A turn that outlived the page must not keep writing into a thread being
    // deleted; abort it before the row goes.
    cancelActiveTurn(me.id, params.id);
    const deleted = await deleteAssistantThread(me.id, params.id);
    if (!deleted) {
      return fail("not_found", "对话不存在", 404);
    }
    return ok({ deleted: true });
  },
});