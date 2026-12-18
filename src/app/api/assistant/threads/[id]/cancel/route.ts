/**
 * app/api/assistant/threads/[id]/cancel/route.ts
 *
 *   POST /api/assistant/threads/:id/cancel   → stop the running turn
 *
 * Closing a connection no longer stops a turn (see `active-turns.ts`); this is
 * the one explicit way to stop one, wired to the composer's stop button. It
 * aborts the turn's own controller, which cancels the upstream model call.
 */
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getAssistantThread } from "@/lib/db/assistant";
import { cancelActiveTurn } from "@/lib/assistant/active-turns";

export const dynamic = "force-dynamic";

export async function POST(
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
  const cancelled = cancelActiveTurn(me.id, thread.id);
  return NextResponse.json({ ok: true, data: { cancelled } });
}
