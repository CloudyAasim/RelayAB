/**
 * app/api/assistant/actions/route.ts
 *
 *   GET /api/assistant/actions?status=pending
 *
 * The queue of changes the assistant has proposed. Reading is available to any
 * signed-in user because a regular user can also have changes proposed to them
 * by an admin assistant; applying is admin-only and lives in [id].
 */
import { defineRoute, fail, ok } from "@/lib/http/api";
import { listAssistantActions } from "@/lib/db/assistant";
import { AssistantActionStatusSchema } from "@/lib/assistant/schema";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "user",
  handler: async ({ req, user: me }) => {
    if (!me) return fail("unauthenticated", "Login required", 401);

    const raw = new URL(req.url).searchParams.get("status");
    const status = raw ? AssistantActionStatusSchema.safeParse(raw) : null;
    if (raw && (!status || !status.success)) {
      return fail("bad_request", "status 不合法", 400);
    }

    const actions = await listAssistantActions(
      me.id,
      status?.success ? status.data : undefined,
    );
    return ok({ actions });
  },
});