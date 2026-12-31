/**
 * app/api/admin/groups/default/route.ts
 *
 *   GET  → { defaultGroupId } — the group a new account lands in
 *   PUT  → set or clear it (body: { groupId: string | null })
 *
 * Kept apart from `/groups/[id]` so "the default" is not addressable as if it
 * were a group id, and so the admin page can read the setting without loading
 * the whole list.
 */
import { GroupDefaultUpdateSchema } from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { getDefaultGroupId, GroupNotFoundError, setDefaultGroupId } from "@/lib/db/groups";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async () => ok({ defaultGroupId: await getDefaultGroupId() }),
});

export const PUT = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const data = await readBody(req, GroupDefaultUpdateSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) =>
        error.issues.map((issue) => issue.message).join("; ") || "invalid body",
    });

    try {
      await setDefaultGroupId(data.groupId);
    } catch (err) {
      if (err instanceof GroupNotFoundError) {
        return fail("group_not_found", err.message, 404);
      }
      throw err;
    }

    return ok({ defaultGroupId: data.groupId });
  },
});
