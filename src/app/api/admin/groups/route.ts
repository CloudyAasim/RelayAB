/**
 * app/api/admin/groups/route.ts
 *
 *   GET  /api/admin/groups   → every group plus its member count
 *   POST /api/admin/groups   → create one
 *
 * Admin-only. Counts come from the same grouped query the admin page uses, so
 * the list API and the rendered list cannot disagree about how many accounts a
 * group holds.
 */
import { GroupCreateSchema } from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import {
  createGroup,
  GroupNameConflictError,
  groupMemberCounts,
  listGroups,
} from "@/lib/db/groups";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async () => {
    const [groups, counts] = await Promise.all([listGroups(), groupMemberCounts()]);
    return ok({
      groups: groups.map((group) => ({ ...group, memberCount: counts.get(group.id) ?? 0 })),
    });
  },
});

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const data = await readBody(req, GroupCreateSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) =>
        error.issues.map((issue) => issue.message).join("; ") || "invalid body",
    });

    try {
      const group = await createGroup(data);
      return ok({ group: { ...group, memberCount: 0 } });
    } catch (err) {
      if (err instanceof GroupNameConflictError) {
        return fail("name_conflict", err.message, 409);
      }
      throw err;
    }
  },
});
