/**
 * app/api/admin/users/[id]/delete-form/route.ts
 *
 * Form-POST variant of the user delete endpoint. Returns 303 redirect
 * so a plain HTML <form> can drive it.
 */
import { DeleteUserFormSchema } from "@/lib/api/contracts/admin";
import { ApiError, defineRoute } from "@/lib/http/api";
import { revalidatePath } from "next/cache";
import { deleteApiKeysByUser } from "@/lib/db/keys";
import { deleteUser, getUserById } from "@/lib/db/users";
import { flashRedirect } from "@/lib/http/flash";
import { apiErrorText, getT } from "@/lib/i18n/server";
import { formatUserIdentity } from "@/lib/user-identity";

const handle = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req, user }) => {
    // The route is an HTML form endpoint: auth failures below are translated
    // back into the same 303 flash redirects the browser form expects.
    if (!user || user.role !== "admin") {
      throw new ApiError("forbidden", "Admin required", 403);
    }

    const contentType = req.headers.get("content-type") ?? "";
    const isFormPost =
      contentType.includes("application/x-www-form-urlencoded") ||
      contentType.includes("multipart/form-data");

    const url = new URL(req.url);
    const pathParts = url.pathname.split("/");
    const id = pathParts[pathParts.length - 2] ?? "";

    let userId = id;
    if (isFormPost) {
      const form = await req.formData();
      const parsed = DeleteUserFormSchema.safeParse({ userId: form.get("userId") });
      if (!parsed.success || parsed.data.userId !== id) {
        return flashRedirect("/admin/accounts/users", {
          kind: "error",
          message: await apiErrorText("bad_request"),
        });
      }
      userId = parsed.data.userId;
    }

    if (userId === user.id) {
      return flashRedirect("/admin/accounts/users", {
        kind: "error",
        message: await apiErrorText("self_delete", "Cannot delete your own account"),
      });
    }

    const existing = await getUserById(userId);
    if (!existing) {
      return flashRedirect("/admin/accounts/users", {
        kind: "error",
        message: await apiErrorText("not_found", "User not found"),
      });
    }

    await deleteApiKeysByUser(userId);
    await deleteUser(userId);

    revalidatePath("/admin/accounts/users");
    const { t } = await getT();
    return flashRedirect("/admin/accounts/users", {
      kind: "ok",
      message: t("admin.users.flash.deleted", {
        name: formatUserIdentity(existing.username, existing.displayName),
      }),
    });
  },
});

export async function POST(
  req: Request,
  context?: { params?: Promise<Record<string, string>> },
): Promise<Response> {
  const res = await handle(req, context?.params ? { params: context.params } : undefined);
  if (res.status === 401 || res.status === 403) {
    return flashRedirect("/admin/accounts/users", {
      kind: "error",
      message: await apiErrorText("forbidden", "Admin required"),
    });
  }
  return res;
}
