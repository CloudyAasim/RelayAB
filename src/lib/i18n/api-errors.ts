/**
 * src/lib/i18n/api-errors.ts
 */
import type { TFunction } from "./types";

const CODE_TO_KEY: Record<string, string> = {
  // auth / session
  unauthenticated: "apiError.unauthenticated",
  forbidden: "apiError.forbidden",
  user_not_found: "apiError.userNotFound",
  // change-password
  wrong_current_password: "settings.password.errorWrongCurrent",
  password_mismatch: "settings.password.errorMismatch",
  password_too_short: "apiError.passwordTooShort",
  password_too_long: "apiError.passwordTooLong",
  password_unchanged: "settings.password.errorUnchanged",
  // sign-in
  invalid_credentials: "apiError.invalidCredentials",
  rate_limited: "apiError.rateLimited",
  bootstrap_failed: "apiError.bootstrapFailed",
  // user API keys
  max_keys_reached: "apiError.maxKeysReached",
  key_force_disabled: "apiError.keyForceDisabled",
  not_found: "apiError.notFound",
  bad_request: "apiError.badRequest",
  bad_json: "apiError.badRequest",
  // generic
  internal_error: "apiError.internal",
  server_error: "apiError.internal",
  update_failed: "apiError.internal",
  delete_failed: "apiError.internal",
  // admin user actions
  self_delete: "apiError.selfDelete",
  username_conflict: "apiError.usernameConflict",
  // Groups: assignment and name collisions. Both are fixed sentences, so the
  // form can resolve the code instead of printing the repository's English.
  group_not_found: "apiError.groupNotFound",
  name_conflict: "apiError.nameConflict",
  // assistant upstream / search settings. The codes that carry a value the
  // server interpolated — `unknown_search_service`, `search_service_not_allowed`
  // — are absent on purpose: their message names the service, and a key with no
  // variable would drop the one useful word in it. They arrive as the fallback.
  no_account_model: "apiError.noAccountModel",
  no_key_model: "apiError.noKeyModel",
  no_upstream: "apiError.noUpstream",
  missing_key: "apiError.assistantMissingKey",
  bad_search_url: "apiError.badSearchUrl",
  private_search_url: "apiError.privateSearchUrl",
  no_search_url: "apiError.noSearchUrl",
  // Search testers and the custom model/media/search probes. `quota_exceeded_credits`
  // rides the same key the gateway emits, so the panel and an API client read the
  // same sentence for the same refusal.
  no_key_to_charge: "apiError.noKeyToCharge",
  quota_exceeded_credits: "apiError.quotaExceededCredits",
  // `probe-raw` says "只支持 http / https" or "URL 不合法"; the typed probes say
  // "API 地址不是合法 URL" / "搜索地址不是合法 URL". All four are fixed
  // sentences, so one localized sentence covers them without losing anything.
  bad_endpoint: "apiError.badEndpoint",
  // Assistant change requests, the credential store, and the per-plan key
  // endpoint. Fixed sentences, and each one is reached by a caller that
  // resolves the code instead of printing the server's message:
  // `PendingActions` for the first two and `already_resolved`, the credential
  // store for `not_created`, `CreateKeyButton` for the plan pair.
  api_key_required: "apiError.apiKeyRequired",
  unexpected_api_key: "apiError.unexpectedApiKey",
  already_resolved: "apiError.alreadyResolved",
  not_created: "apiError.notCreated",
  plan_not_found: "apiError.planNotFound",
  plan_not_allowed: "apiError.planNotAllowed",
};

/**
 * Codes that are emitted and deliberately left out, and why. Both reasons are
 * about the reader: dropping the one word that mattered, or writing a sentence
 * no screen can reach, is worse than the fallback.
 *
 * *The message is the payload.* A fixed sentence loses it:
 *   - `apply_failed` — `describeApplyFailure` lists what is actually wrong with
 *     the configuration being applied.
 *   - `bad_state` — three variants, one of them an arbitrary `checked.message`.
 *   - `no_openai_provider` — names the model and the providers on offer.
 *   - `not_configured` — cascades from four `assistant.*` keys the chat route
 *     already picks between; the message is one of them.
 *   - `search_failed` — a transport string (`fetch failed`, a status line).
 *   - `decrypt_failed` — the cipher error is the only thing that identifies it.
 *   - `no_credential` — two reasons, worded differently by the three testers.
 *   - `bad_base_url`, `bad_probe_path`, `missing_baseUrl`, `missing_apiKey` —
 *     these belong to `admin/plans/probe-client.ts`'s own `ERROR_KEYS`, which
 *     the probe panel reads. Mapping them here would make a second source of
 *     truth for the same four failures.
 *
 * *No screen resolves the code.* `bad_artifact`, `no_content` and
 * `upstream_unavailable` are answered only by
 * `/api/assistant/artifacts/[id]`, whose address is handed to the browser as an
 * image or media `src` — nothing fetches it and renders a sentence about it.
 * `no_audio` reaches the UI only through the testers' raw-response panels,
 * which print the body on purpose. A key for any of them would be dead code.
 *
 * `unauthorized`, `invalid_request` and `model_not_allowed` are the public
 * `/api/v1` surface: the message there is already a sentence written for the
 * caller, and the same code means different things in different handlers.
 */

export function apiErrorMessage(
  t: TFunction,
  code: string | undefined,
  fallback?: string,
): string {
  const key = code ? CODE_TO_KEY[code] : undefined;
  if (key) {
    const localized = t(key);
    if (localized !== key) return localized;
  }
  return fallback ?? t("common.failed");
}

/**
 * The same localization for a wire shape that is not consistent about itself.
 *
 * Most routes answer `error: { code, message }`. The provider probes do not:
 * when the upstream itself is the thing that failed, `/test` and `/models`
 * pass the probe's own message through as `error: "HTTP 502"`, because the
 * verdict is the point of those endpoints and a code would throw it away.
 *
 * Only one of those shapes is visible at a time to a component — the same
 * button reports both a 403 and an upstream 502 — so the discrimination has to
 * live here rather than being repeated at every call site, and `data.error?.code`
 * silently reading `undefined` off a string is exactly the bug that avoids.
 * A bare string has no code to localize, so it is its own fallback.
 */
export function wireErrorMessage(
  t: TFunction,
  error: unknown,
  fallback?: string,
): string {
  if (error && typeof error === "object") {
    const { code, message } = error as { code?: unknown; message?: unknown };
    return apiErrorMessage(
      t,
      typeof code === "string" ? code : undefined,
      typeof message === "string" ? message : fallback,
    );
  }
  if (typeof error === "string" && error.trim() !== "") return error;
  return fallback ?? t("common.failed");
}
