/**
 * app/api/me/search-test/route.ts
 *
 *   POST /api/me/search-test  → run one query against the backend
 *
 * **The test is a real search and is billed as one.** It goes through the same
 * settlement as `POST /v1/search`: the account that pressed the button pays the
 * price, the call is recorded in the usage tables, and the balance moves.
 *
 * It is not gated on the provider being enabled — this is the diagnostic an
 * operator runs to find out why search is not working. A failed search is not
 * charged.
 */
import { SearchTestInputSchema } from "@/lib/api/contracts/me";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";
import { getUserById } from "@/lib/db/users";
import { WebSearchError } from "@/lib/assistant/web-search";
import { attributionKeyFor, runBilledSearch } from "@/lib/search/billing";

export const dynamic = "force-dynamic";

export const POST = defineRoute({
  auth: "user",
  handler: async ({ req, user: session }) => {
    if (!session) return fail("unauthenticated", "Login required", 401);
    // Any signed-in user may test search with their own account: the call is
    // billed to the caller, so it is not an admin-only operation.
    const me = await getUserById(session.id);
    if (!me) {
      return fail("not_found", "Account not found", 404);
    }

    const parsed = await readBody(req, SearchTestInputSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) => error.issues[0]?.message ?? "invalid body",
    });

    const started = Date.now();
    try {
      // A credit that cannot be seen in any report is a credit nobody can
      // audit, and a usage row has to hang off a real key. An account with no
      // key at all cannot be charged this way.
      const apiKeyId = await attributionKeyFor(me.id);
      if (!apiKeyId) {
        return fail(
          "no_key_to_charge",
          "这个账号还没有密钥，无法记账 —— 先在「我的密钥与额度」里创建一把，再来测试。",
          400,
        );
      }

      const settled = await runBilledSearch({
        query: parsed.query,
        limit: parsed.limit ?? 5,
        user: me,
        apiKeyId,
        // No key was used — a person pressed a button — so no key is marked used.
        touchKey: false,
        ...(parsed.service ? { serviceId: parsed.service } : {}),
      });
      return ok({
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
      if (!(err instanceof WebSearchError)) {
        // Unknown exceptions can contain transport, SQL or credential detail.
        // Keep the endpoint's search_failed shape without echoing them.
        console.error("[api] unhandled error");
        return fail("search_failed", "搜索失败", 502);
      }
      // A balance that cannot cover the call is a refusal, not a search
      // failure: 429, and the call never reached the vendor.
      if (err.code === "quota_exceeded") {
        return fail("quota_exceeded_credits", err.message, 429);
      }
      return fail(
        "search_failed",
        err.message,
        err.code === "not_configured" ? 503 : 502,
      );
    }
  },
});