/**
 * app/api/admin/plans/probe/route.ts
 *
 * POST /api/admin/plans/probe  → GET the plan's `probePath` and return whatever
 * the vendor answered.
 *
 * Body: { id?, baseUrl?, apiKey?, probePath? }
 */
import { defineRoute, fail, ok, readJson } from "@/lib/http/api";
import { decryptSecret } from "@/lib/crypto/secrets";
import { getPlanById } from "@/lib/db/plans";
import { isLocalPlan } from "@/lib/plans/types";

export const dynamic = "force-dynamic";

interface ProbeBody {
  id?: string;
  baseUrl?: string;
  apiKey?: string;
  probePath?: string;
}

export const POST = defineRoute({
  auth: "admin",
  adminAnonymousForbidden: true,
  handler: async ({ req }) => {
    const body = (await readJson(req, "Invalid JSON body")) as ProbeBody;

    const stored = typeof body.id === "string" && body.id ? await getPlanById(body.id) : null;
    // A local plan stores no credential; decrypting its empty blob would throw
    // before the empty-address check below. There is no vendor quota to read
    // for it in the first place.
    if (stored && isLocalPlan(stored)) {
      return fail("local_plan", "Local plans have no vendor quota to probe", 400);
    }
    const baseUrl = (body.baseUrl ?? stored?.baseUrl ?? "").trim();
    const probePath = (body.probePath ?? stored?.probePath ?? "/v1/token_plan/remains").trim();
    const apiKey =
      typeof body.apiKey === "string" && body.apiKey
        ? body.apiKey
        : stored
          ? decryptSecret(stored.encryptedApiKey)
          : "";

    if (!baseUrl) {
      return fail("missing_baseUrl", "baseUrl is required", 400);
    }
    if (!apiKey) {
      return fail("missing_apiKey", "apiKey is required", 400);
    }
    if (!probePath.startsWith("/")) {
      return fail("bad_probe_path", "probePath must start with /", 400);
    }

    let url: URL;
    try {
      const base = new URL(baseUrl);
      url = new URL(`${base.pathname.replace(/\/$/, "")}${probePath}`, base.origin);
      // The same containment the live proxy enforces: a probe must not be a way to
      // ask this server to fetch a different host.
      if (url.origin !== base.origin) throw new Error("probe path escapes the plan origin");
    } catch (err) {
      return fail(
        "bad_base_url",
        err instanceof Error ? err.message : "baseUrl is not a valid URL",
        400,
      );
    }

    const startedAt = Date.now();
    let upstream: Response;
    try {
      upstream = await fetch(url.toString(), {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "x-api-key": apiKey,
          Accept: "application/json",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      // The transport's own message is English ("fetch failed", "This operation
      // was aborted") and reads as a crash on a Chinese screen, so it is never the
      // headline: `errorCode` is the contract the panel translates, and
      // `errorDetail` is kept only as the muted diagnostic under it.
      return ok({
        ok: false,
        status: 0,
        latencyMs: Date.now() - startedAt,
        errorCode: "network",
        errorDetail: err instanceof Error ? err.message : undefined,
      });
    }
    const latencyMs = Date.now() - startedAt;

    const text = await upstream.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      // Not JSON — the caller still gets to see it, verbatim.
    }

    // No `error` field: the vendor's own text is already `body`, and the HTTP
    // badge states the status. Restating it here produced a second, English copy
    // of the same fact above the raw response.
    return ok({
      ok: upstream.ok,
      status: upstream.status,
      latencyMs,
      path: probePath,
      ...(parsed === null ? { body: text } : { body: parsed }),
    });
  },
});
