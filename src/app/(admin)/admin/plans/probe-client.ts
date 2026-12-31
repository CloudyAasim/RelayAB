/**
 * The one call to `POST /api/admin/plans/probe`.
 *
 * Both callers — the table's row action and the edit form's per-row button —
 * used to carry their own copy of this fetch, and both painted whatever the
 * route said straight onto the screen: "baseUrl is required", undici's
 * "fetch failed", or the vendor's English body. On a Chinese screen that reads
 * as a crash rather than as a plan whose quota could not be read.
 *
 * So the route's `code` is the contract now. It is mapped to a dictionary key
 * here, and any raw text the route (or the transport) carries is demoted to a
 * muted diagnostic line under the real message — useful when a vendor rejects
 * a URL, never the headline.
 */

export interface ProbeResultData {
  ok: boolean;
  /** `0` when the request never reached the vendor — see `errorCode`. */
  status: number;
  latencyMs: number;
  path?: string;
  body?: unknown;
  /** `network` when the relay's own fetch threw; there is no HTTP status. */
  errorCode?: "network";
  /** The transport's own message — English, internal, diagnostics only. */
  errorDetail?: string;
}

export interface ProbeFailure {
  /** Dictionary key naming what went wrong, in the reader's language. */
  messageKey: string;
  /** Raw text from the route or the transport; rendered small and muted. */
  detail?: string;
}

export type ProbeOutcome =
  | { kind: "result"; result: ProbeResultData }
  | { kind: "failure"; failure: ProbeFailure };

const ERROR_KEYS: Record<string, string> = {
  forbidden: "admin.plans.probe.error.forbidden",
  bad_json: "admin.plans.probe.error.badJson",
  missing_baseUrl: "admin.plans.probe.error.missingBaseUrl",
  missing_apiKey: "admin.plans.probe.error.missingApiKey",
  bad_probe_path: "admin.plans.probe.error.badPath",
  bad_base_url: "admin.plans.probe.error.badBaseUrl",
};

export interface ProbeRequest {
  /** Probe the stored plan, reusing its saved key. */
  id?: string;
  baseUrl?: string;
  apiKey?: string;
  probePath?: string;
}

export async function runProbe(req: ProbeRequest): Promise<ProbeOutcome> {
  let data: unknown;
  try {
    const res = await fetch("/api/admin/plans/probe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    });
    data = await res.json();
  } catch (err) {
    // The relay itself did not answer (offline, restarted, HTML error page).
    return {
      kind: "failure",
      failure: {
        messageKey: "admin.plans.probe.error.request",
        detail: err instanceof Error ? err.message : undefined,
      },
    };
  }
  return interpretProbe(data);
}

/**
 * The route answers two different failure shapes, and only one of them is a
 * failure of the *panel*:
 *
 *   - a validation problem is `{ ok: false, error: { code, message } }`
 *   - a vendor answer is the probe result itself, `ok: false` and all, and is
 *     data to render — the HTTP badge and the raw body explain it
 *
 * Discriminating on `typeof error === "object"` keeps the second from being
 * swallowed as an error.
 */
export function interpretProbe(data: unknown): ProbeOutcome {
  const wire = (data && typeof data === "object" ? data : {}) as {
    ok?: unknown;
    data?: unknown;
    error?: unknown;
  };

  // Canonical envelope from /api/admin/plans/probe: probe verdict is data.
  if (wire.ok === true && wire.data && typeof wire.data === "object") {
    const result = wire.data as Record<string, unknown>;
    return {
      kind: "result",
      result: {
        ok: result.ok === true,
        status: typeof result.status === "number" ? result.status : 0,
        latencyMs: typeof result.latencyMs === "number" ? result.latencyMs : 0,
        ...(typeof result.path === "string" ? { path: result.path } : {}),
        ...(result.body !== undefined ? { body: result.body } : {}),
        ...(result.errorCode === "network" ? { errorCode: "network" as const } : {}),
        ...(typeof result.errorDetail === "string" && result.errorDetail
          ? { errorDetail: result.errorDetail }
          : {}),
      },
    };
  }

  if (wire.ok === false && wire.error && typeof wire.error === "object") {
    const coded = wire.error as { code?: unknown; message?: unknown };
    const code = typeof coded.code === "string" ? coded.code : "";
    return {
      kind: "failure",
      failure: {
        messageKey: ERROR_KEYS[code] ?? "admin.plans.probe.failed",
        detail: typeof coded.message === "string" && coded.message ? coded.message : undefined,
      },
    };
  }

  return {
    kind: "failure",
    failure: { messageKey: "admin.plans.probe.error.request" },
  };
}
