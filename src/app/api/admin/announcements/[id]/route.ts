/**
 * app/api/admin/announcements/[id]/route.ts
 *
 *   GET     → one row
 *   PATCH   → edit it (enable, pin, retitle, move the window)
 *   DELETE  → remove it
 *
 * PATCH is a merge, not a replace: `{enabled:false}` is the switch in the list,
 * and it must not require the caller to resend the title and body it is not
 * touching.
 */
import { AnnouncementDtoSchema, AnnouncementUpdateSchema } from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import {
  AnnouncementValidationError,
  deleteAnnouncement,
  getAnnouncementById,
  updateAnnouncement,
} from "@/lib/db/announcements";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const announcement = await getAnnouncementById(params.id);
    if (!announcement) {
      return fail("not_found", "Announcement not found", 404);
    }
    return ok({ announcement: AnnouncementDtoSchema.parse(announcement) });
  },
});

export const PATCH = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req, params }) => {
    const data = await readBody(req, AnnouncementUpdateSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) =>
        error.issues.map((issue) => issue.message).join("; ") || "invalid body",
    });

    try {
      const announcement = await updateAnnouncement(params.id, data);
      if (!announcement) {
        return fail("not_found", "Announcement not found", 404);
      }
      return ok({ announcement: AnnouncementDtoSchema.parse(announcement) });
    } catch (err) {
      if (err instanceof AnnouncementValidationError) {
        return fail("bad_request", err.issues.join("; "), 400);
      }
      throw err;
    }
  },
});

export const DELETE = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const removed = await deleteAnnouncement(params.id);
    if (!removed) {
      return fail("not_found", "Announcement not found", 404);
    }
    return ok({ deletedAnnouncementId: params.id });
  },
});
