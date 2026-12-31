/**
 * app/api/admin/announcements/route.ts
 *
 *   GET  /api/admin/announcements   → every row, whatever its state
 *   POST /api/admin/announcements   → write one
 *
 * Admin-only, and the *whole* list rather than the active one: an announcement
 * that has not started yet, or has finished, is invisible to a reader but is
 * exactly what an admin needs to see to know what they scheduled.
 */
import { AnnouncementCreateSchema, AnnouncementDtoSchema } from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import {
  AnnouncementValidationError,
  createAnnouncement,
  listAnnouncements,
} from "@/lib/db/announcements";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async () => {
    const announcements = await listAnnouncements();
    return ok({
      announcements: announcements.map((announcement) =>
        AnnouncementDtoSchema.parse(announcement),
      ),
    });
  },
});

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const data = await readBody(req, AnnouncementCreateSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) =>
        error.issues.map((issue) => issue.message).join("; ") || "invalid body",
    });

    try {
      const announcement = await createAnnouncement(data);
      return ok({ announcement: AnnouncementDtoSchema.parse(announcement) });
    } catch (err) {
      if (err instanceof AnnouncementValidationError) {
        return fail("bad_request", err.issues.join("; "), 400);
      }
      throw err;
    }
  },
});
