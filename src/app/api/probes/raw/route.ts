/**
 * app/api/probes/raw/route.ts
 *
 *   POST /api/probes/raw
 *   Body: { method, url, headers?, body? }
 *
 * The escape hatch for vendors whose endpoint or payload this page does not
 * model: send exactly what the vendor documents, see exactly what came back.
 * Nothing is stored; `http(s)` only.
 */
import { RawProbeInputSchema } from "@/lib/api/contracts/probes";
import { defineRoute, fail, ok, readBody } from "@/lib/http/api";

export const dynamic = "force-dynamic";

export const POST = defineRoute({
  auth: "user",
  handler: async ({ req }) => {
    const { method, url, headers, body: payload } = await readBody(req, RawProbeInputSchema, {
      badJsonMessage: "Invalid JSON body",
      badRequestMessage: (error) => error.issues[0]?.message ?? "参数不合法",
    });

    try {
      const target = new URL(url);
      if (target.protocol !== "http:" && target.protocol !== "https:") {
        return fail("bad_endpoint", "只支持 http / https", 400);
      }
    } catch {
      return fail("bad_endpoint", "URL 不合法", 400);
    }

    const started = Date.now();
    try {
      const res = await fetch(url, {
        method,
        headers: headers ?? {},
        ...(method === "GET" || method === "DELETE" ? {} : { body: payload ?? "" }),
        signal: AbortSignal.timeout(120_000),
      });
      const latencyMs = Date.now() - started;
      const text = await res.text().catch(() => "");
      return ok({
        url,
        method,
        status: res.status,
        ok: res.ok,
        latencyMs,
        contentType: res.headers.get("content-type") ?? "",
        text: text.slice(0, 20_000),
      });
    } catch (err) {
      return ok({
        url,
        method,
        status: 0,
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },
});