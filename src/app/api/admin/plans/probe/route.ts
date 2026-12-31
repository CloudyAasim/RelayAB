/**
 * app/api/admin/plans/probe/route.ts
 *
 * POST /api/admin/plans/probe → GET the plan's `probePath` and return whatever
 * the vendor answered.
 *
 * Body: { id?, baseUrl?, apiKey?, probePath? }
 *
 * The panel sends the *unsaved* form values here, so a typo in the base URL or
 * the probe path is caught before the row exists; passing `id` instead (or
 * along with a blank `apiKey`) reuses the stored credential, which is how the
 * table's "probe" button reads a plan's remaining quota without ever putting the
 * key back in the browser.
 *
 * The response body is the vendor's own — MiniMax's
 * `/v1/token_plan/remains` is the only thing that knows what quota is left, and
 * reformatting it here would make the panel show a second, worse copy of
 * numbers the vendor already rendered.
 */
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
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

export async function POST(req: Request): Promise<Response> {
  const me = await getCurrentUser();
  if (!me || me.role !== "admin") {
    return NextResponse.json(
      { ok: false, error: { code: "forbidden", message: "Admin required" } },
      { status: 403 },
    );
  }

  let body: ProbeBody;
  try {
    const parsed: unknown = await req.json();
    body = (parsed ?? {}) as ProbeBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "bad_json", message: "Invalid JSON body" } },
      { status: 400 },
    );
  }

  const stored = typeof body.id === "string" && body.id ? await getPlanById(body.id) : null;
  // A local plan stores no credential; decrypting its empty blob would throw
  // before the empty-address check below. There is no vendor quota to read
  // for it in the first place.
  if (stored && isLocalPlan(stored)) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "local_plan",
          message: "Local plans have no vendor quota to probe",
        },
      },
      { status: 400 },
    );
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
    return NextResponse.json(
      { ok: false, error: { code: "missing_baseUrl", message: "baseUrl is required" } },
      { status: 400 },
    );
  }
  if (!apiKey) {
    return NextResponse.json(
      { ok: false, error: { code: "missing_apiKey", message: "apiKey is required" } },
      { status: 400 },
    );
  }
  if (!probePath.startsWith("/")) {
    return NextResponse.json(
      { ok: false, error: { code: "bad_probe_path", message: "probePath must start with /" } },
      { status: 400 },
    );
  }

  let url: URL;
  try {
    const base = new URL(baseUrl);
    url = new URL(`${base.pathname.replace(/\/$/, "")}${probePath}`, base.origin);
    // The same containment the live proxy enforces: a probe must not be a way to
    // ask this server to fetch a different host.
    if (url.origin !== base.origin) throw new Error("probe path escapes the plan origin");
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "bad_base_url",
          message: err instanceof Error ? err.message : "baseUrl is not a valid URL",
        },
      },
      { status: 400 },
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
    return NextResponse.json({
      ok: true,
      data: {
        ok: false,
        status: 0,
        latencyMs: Date.now() - startedAt,
        errorCode: "network",
        errorDetail: err instanceof Error ? err.message : undefined,
      },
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
  return NextResponse.json({
    ok: true,
    data: {
      ok: upstream.ok,
      status: upstream.status,
      latencyMs,
      path: probePath,
      ...(parsed === null ? { body: text } : { body: parsed }),
    },
  });
}
