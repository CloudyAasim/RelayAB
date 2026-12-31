/**
 * app/api/admin/users/[id]/reset-password/route.ts
 *
 * POST /api/admin/users/[id]/reset-password
 * Generates a new random password and returns it ONCE.
 */
import { PasswordResetResultSchema } from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok } from "@/lib/http/api";
import { generateInitialPassword } from "@/lib/crypto/password";
import { resetUserPassword } from "@/lib/db/users";

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ params }) => {
    const newPassword = generateInitialPassword();
    const updated = await resetUserPassword(params.id, newPassword);
    if (!updated) {
      return fail("not_found", "User not found", 404);
    }
    return ok(
      PasswordResetResultSchema.parse({
        userId: params.id,
        generatedPassword: newPassword,
      }),
    );
  },
});
