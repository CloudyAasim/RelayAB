/**
 * app/api/admin/search-providers/[id]/test/route.ts
 *
 *   POST → run one query through exactly this provider
 *
 * The test is a real search and is billed as one. It deliberately runs even
 * when the provider is disabled: a diagnostic that refuses to run cannot answer
 * whether the provider works. A failed search is not charged.
 */
import { SearchProviderTestSchema } from "@/lib/api/contracts/admin";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { getUserById } from "@/lib/db/users";
import { getSearchProviderById } from "@/lib/db/search-providers";
import { WebSearchError } from "@/lib/assistant/web-search";
import { attributionKeyFor, runBilledSearch } from "@/lib/search/billing";

export const dynamic = "force-dynamic";

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req, user, params }) => {
    // The full account row, not the session's copy of it: the quota and the
    // balance that gets charged live on the user record.
    const me = user ? await getUserById(user.id) : null;
    if (!me) {
      return fail("not_found", "Account not found", 404);
    }

    // A provider that is not there is a 404, not a failed search: the question
    // "does this backend work?" has no subject.
    const row = await getSearchProviderById(params.id);
    if (!row) {
      return fail("not_found", "Search provider not found", 404);
    }

    const data = await readBody(req, SearchProviderTestSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) => error.issues[0]?.message ?? "invalid body",
    });

    const started = Date.now();
    try {
      // A credit that cannot be seen in any report is a credit nobody can
      // audit, and a usage row has to hang off a real key.
      const apiKeyId = await attributionKeyFor(me.id);
      if (!apiKeyId) {
        return fail(
          "no_key_to_charge",
          "这个账号还没有密钥，无法记账 —— 先在「我的密钥与额度」里创建一把，再来测试。",
          400,
        );
      }

      const settled = await runBilledSearch({
        query: data.query,
        limit: data.limit ?? 5,
        user: me,
        apiKeyId,
        // No key was used — a person pressed a button — so no key is marked used.
        touchKey: false,
        // This provider, whether or not it is the one currently serving.
        providerId: params.id,
      });
      return ok({
        providerId: settled.outcome.providerId,
        provider: settled.outcome.provider,
        backend: settled.outcome.backend,
        query: settled.outcome.query,
        results: settled.outcome.results,
        latencyMs: Date.now() - started,
        // The price this call cost, and the balance it left behind.
        credits: settled.credits,
        remaining: settled.user
          ? Math.max(0, settled.user.quotaLimit - settled.user.quotaUsed)
          : null,
        billed: true,
      });
    } catch (err) {
      const message = err instanceof WebSearchError ? err.message : "搜索失败";
      // A balance that cannot cover the call is a refusal, not a search failure:
      // 429, and the call never reached the vendor.
      if (err instanceof WebSearchError && err.code === "quota_exceeded") {
        return fail("quota_exceeded_credits", message, 429);
      }
      // A row that exists but cannot answer is a bad configuration (400), not a
      // missing backend (503): the question "does this provider work?" has a
      // subject, and the answer is "this configuration cannot work".
      const unusable = err instanceof WebSearchError && err.code === "not_configured";
      return fail(unusable ? "bad_request" : "search_failed", message, unusable ? 400 : 502);
    }
  },
});
