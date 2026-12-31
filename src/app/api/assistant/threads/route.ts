/**
 * app/api/assistant/threads/route.ts
 *
 *   GET  /api/assistant/threads        → the caller's conversations
 *   POST /api/assistant/threads         → start an empty one
 *
 * Every query is scoped to the session user, so a thread id from another
 * account is simply not found rather than readable.
 */
import { defineRoute, fail, ok } from "@/lib/http/api";
import { createAssistantThread, listAssistantThreads } from "@/lib/db/assistant";
import { getServerLocale } from "@/lib/i18n/server";
import { translate } from "@/lib/i18n/dict";
import { findActiveThreadForUser } from "@/lib/assistant/active-turns";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "user",
  handler: async ({ user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    const threads = await listAssistantThreads(me.id, 100);
    // A turn outlives the page that started it, so the history read carries
    // the in-flight thread id rather than adding another request.
    const activeThreadId = findActiveThreadForUser(me.id);
    return ok({ threads, activeThreadId });
  },
});

export const POST = defineRoute({
  auth: "user",
  handler: async ({ user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);
    // The title is the reader's language: it is stored and shown in their list.
    const locale = await getServerLocale();
    const thread = await createAssistantThread(me.id, translate(locale, "assistant.newThread"));
    return ok({ thread });
  },
});