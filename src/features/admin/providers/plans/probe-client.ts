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

import { ApiClientError } from "@/lib/client/api";
import { adminApi } from "@/features/admin/api";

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
  try {
    const data = await adminApi.plans.probe(req);
    return interpretProbe(data);
  } catch (err) {
    if (err instanceof ApiClientError) {
      return {
        kind: "failure",
        failure: {
          messageKey: ERROR_KEYS[err.code] ?? "admin.plans.probe.failed",
          ...(err.message ? { detail: err.message } : {}),
        },
      };
    }
    // The relay itself did not answer (offline, restarted, HTML error page).
    return {
      kind: "failure",
      failure: {
        messageKey: "admin.plans.probe.error.request",
        detail: err instanceof Error ? err.message : undefined,
      },
    };
  }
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
function resultOutcome(raw: Record<string, unknown>): ProbeOutcome {
  return {
    kind: "result",
    result: {
      ok: raw.ok === true,
      status: typeof raw.status === "number" ? raw.status : 0,
      latencyMs: typeof raw.latencyMs === "number" ? raw.latencyMs : 0,
      ...(typeof raw.path === "string" ? { path: raw.path } : {}),
      ...(raw.body !== undefined ? { body: raw.body } : {}),
      ...(raw.errorCode === "network" ? { errorCode: "network" as const } : {}),
      ...(typeof raw.errorDetail === "string" && raw.errorDetail
        ? { errorDetail: raw.errorDetail }
        : {}),
    },
  };
}

export function interpretProbe(data: unknown): ProbeOutcome {
  const wire = (data && typeof data === "object" ? data : {}) as {
    ok?: unknown;
    data?: unknown;
    error?: unknown;
    status?: unknown;
    latencyMs?: unknown;
  };

  // Canonical envelope from /api/admin/plans/probe: probe verdict is data.
  if (wire.ok === true && wire.data && typeof wire.data === "object") {
    return resultOutcome(wire.data as Record<string, unknown>);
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

  // `apiFetch` has already unwrapped the envelope. A vendor failure is still a
  // successful transport call whose data carries `ok: false`, and it has to be
  // rendered as a probe result rather than mistaken for a request failure.
  if (
    (wire.ok === true || wire.ok === false) &&
    (typeof wire.status === "number" || typeof wire.latencyMs === "number")
  ) {
    return resultOutcome(wire as Record<string, unknown>);
  }

  return {
    kind: "failure",
    failure: { messageKey: "admin.plans.probe.error.request" },
  };
}
