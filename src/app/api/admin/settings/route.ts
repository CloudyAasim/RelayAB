/**
 * app/api/admin/settings/route.ts
 *
 *   GET /api/admin/settings   → current settings
 *   PUT /api/admin/settings   → update them
 *
 * `publicUrl`/`consoleUrl` are operational settings; the remaining fields are
 * presentation. Announcements live under /api/admin/announcements.
 */
import { AdminSettingsUpdateSchema } from "@/lib/api/contracts/admin";
import { defineRoute, ok, readBody } from "@/lib/http/api";
import { revalidatePath } from "next/cache";
import { loadConfig } from "@/lib/config";
import { getSettings, updateSettings } from "@/lib/db/settings";
import { buildModelCatalog } from "@/lib/docs/catalog";

export const dynamic = "force-dynamic";

export const GET = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async () => {
    const [settings, catalog] = await Promise.all([
      getSettings(),
      buildModelCatalog(),
    ]);
    const cfg = loadConfig();

    return ok({
      settings,
      // The env value is shown as the fallback it is, not as if it were a
      // stored setting — an operator editing the field should know which one
      // they are actually changing.
      envPublicUrl: cfg.RELAY_PUBLIC_URL ?? null,
      envConsoleUrl: cfg.RELAY_CONSOLE_URL ?? null,
      // Which models exist, so the notes editor can offer the real ids.
      models: catalog.models.map((m) => ({ id: m.id, kind: m.kind, displayName: m.displayName })),
    });
  },
});

export const PUT = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const data = await readBody(req, AdminSettingsUpdateSchema, {
      badJsonMessage: "Invalid JSON",
      badRequestMessage: (error) => error.issues[0]?.message ?? "参数不合法",
    });

    const settings = await updateSettings(data);

    // Everything on this form is documentation, and the docs render it into
    // their own outline. Say so to the server cache, or a reader can be served
    // an outline that predates the save.
    for (const path of [
      "/",
      "/docs",
      "/dashboard/docs",
      "/admin/docs",
      "/dashboard/models",
      "/dashboard/settings",
    ]) {
      revalidatePath(path, "layout");
    }

    return ok({ settings });
  },
});
