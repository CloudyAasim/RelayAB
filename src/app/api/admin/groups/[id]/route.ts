/**
 * app/api/admin/groups/[id]/route.ts
 *
 *   GET     → one group
 *   PATCH   → edit it; the new scope is pushed onto every member
 *   DELETE  → remove it, leaving members ungrouped with their current scope
 *
 * PATCH is a merge, so the toggle that only changes `allowedModels` does not
 * have to resend the name or the other scope fields.
 */
import { GroupUpdateSchema } from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import {
  deleteGroup,
  getGroupById,
  GroupNameConflictError,
  groupMemberCounts,
  updateGroup,
} from "@/lib/db/groups";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const [group, counts] = await Promise.all([getGroupById(params.id), groupMemberCounts()]);
    if (!group) {
      return fail("not_found", "Group not found", 404);
    }
    return ok({
      group: { ...group, memberCount: counts.get(group.id) ?? 0 },
    });
  },
});

export const PATCH = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req, params }) => {
    const data = await readBody(req, GroupUpdateSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) =>
        error.issues.map((issue) => issue.message).join("; ") || "invalid body",
    });

    try {
      const group = await updateGroup(params.id, data);
      if (!group) {
        return fail("not_found", "Group not found", 404);
      }
      const counts = await groupMemberCounts();
      return ok({
        group: { ...group, memberCount: counts.get(group.id) ?? 0 },
      });
    } catch (err) {
      if (err instanceof GroupNameConflictError) {
        return fail("name_conflict", err.message, 409);
      }
      if (err instanceof Error && err.name === "ZodError") {
        return fail("bad_request", "Invalid group data", 400);
      }
      throw err;
    }
  },
});

export const DELETE = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const removed = await deleteGroup(params.id);
    if (!removed) {
      return fail("not_found", "Group not found", 404);
    }
    return ok({ deletedGroupId: params.id });
  },
});
