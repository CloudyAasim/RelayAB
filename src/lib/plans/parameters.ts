/**
 * src/lib/plans/parameters.ts
 *
 * Request parameters a local plan ("其它服务商") forces into every call.
 *
 * A local plan is a service, not a provider model: the operator chooses its
 * behaviour once and clients only name its public model. For a high-concurrency
 * translation service the useful knobs are the ones that cut latency — turning
 * thinking off or holding it to a low effort — and the same mechanism carries
 * temperature, token caps and arbitrary vendor fields. Values here are forced
 * over the client's body, the same way a provider's parameter policy `force`
 * rule is, while the fields that describe the request itself (`model`,
 * `messages`, streaming) always stay the client's.
 */
import type { PlanPoolEntry } from "./types";

export type LocalPlanSurface = "openai-chat" | "anthropic-messages";

/** Fields a plan parameter may never replace: they describe the request. */
export const LOCAL_PLAN_PROTECTED_PARAMETERS = [
  "model",
  "messages",
  "stream",
  "stream_options",
  "input",
  "contents",
] as const;

/** Common `reasoning_effort` spellings offered in the editor. */
export const LOCAL_PLAN_REASONING_LEVELS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
] as const;

/** Common `thinking.type` values offered in the editor. */
export const LOCAL_PLAN_THINKING_TYPES = ["disabled", "adaptive", "enabled"] as const;

const MAX_PARAMETERS_BYTES = 32 * 1024;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export type NormalizeLocalPlanParametersResult =
  | { ok: true; parameters: Record<string, unknown> }
  | { ok: false; issues: string[] };

/**
 * Validate and copy a plan's forced parameters.
 *
 * The known latency knobs get shape checks so a typo is refused at save time
 * rather than sent upstream as a 400 on every translation request. Anything
 * else is kept verbatim, which is the point of the free-form object: a vendor
 * field this build has not heard of must still be expressible.
 */
export function normalizeLocalPlanParameters(raw: unknown): NormalizeLocalPlanParametersResult {
  if (raw === undefined || raw === null) return { ok: true, parameters: {} };
  if (!isPlainObject(raw)) {
    return { ok: false, issues: ["parameters must be a JSON object"] };
  }

  const issues: string[] = [];
  const parameters: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(raw)) {
    if (!key.trim()) {
      issues.push("parameters keys must not be empty");
      continue;
    }
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      issues.push(`parameters cannot use the reserved key "${key}"`);
      continue;
    }
    if ((LOCAL_PLAN_PROTECTED_PARAMETERS as readonly string[]).includes(key)) {
      issues.push(`parameters cannot override "${key}"`);
      continue;
    }
    if (value === undefined) continue;

    switch (key) {
      case "reasoning_effort": {
        if (typeof value !== "string") {
          issues.push("parameters.reasoning_effort must be a string");
          break;
        }
        const trimmed = value.trim();
        if (trimmed) parameters[key] = trimmed;
        break;
      }
      case "thinking": {
        if (!isPlainObject(value)) {
          issues.push("parameters.thinking must be an object");
          break;
        }
        if (value.type !== undefined && (typeof value.type !== "string" || !value.type.trim())) {
          issues.push("parameters.thinking.type must be a non-empty string");
          break;
        }
        if (
          value.budget_tokens !== undefined &&
          (typeof value.budget_tokens !== "number" ||
            !Number.isInteger(value.budget_tokens) ||
            value.budget_tokens <= 0)
        ) {
          issues.push("parameters.thinking.budget_tokens must be a positive integer");
          break;
        }
        parameters[key] = {
          ...value,
          ...(typeof value.type === "string" ? { type: value.type.trim() } : {}),
        };
        break;
      }
      case "temperature": {
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
          issues.push("parameters.temperature must be a non-negative number");
          break;
        }
        parameters[key] = value;
        break;
      }
      case "top_p": {
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
          issues.push("parameters.top_p must be a number between 0 and 1");
          break;
        }
        parameters[key] = value;
        break;
      }
      case "max_tokens": {
        if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
          issues.push("parameters.max_tokens must be a positive integer");
          break;
        }
        parameters[key] = value;
        break;
      }
      default: {
        parameters[key] = value;
        break;
      }
    }
  }

  if (issues.length > 0) return { ok: false, issues };
  if (JSON.stringify(parameters).length > MAX_PARAMETERS_BYTES) {
    return { ok: false, issues: [`parameters must be smaller than ${MAX_PARAMETERS_BYTES} bytes`] };
  }
  return { ok: true, parameters };
}

/** The subset of parameters that makes sense on one client surface. */
export function localPlanParametersForSurface(
  parameters: Record<string, unknown> | undefined,
  surface: LocalPlanSurface,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parameters ?? {})) {
    if ((LOCAL_PLAN_PROTECTED_PARAMETERS as readonly string[]).includes(key)) continue;
    // Anthropic Messages has no `reasoning_effort`; sending it would make a
    // native Anthropic upstream reject the whole request. `thinking` is the
    // equivalent switch and stays.
    if (surface === "anthropic-messages" && key === "reasoning_effort") continue;
    out[key] = value;
  }
  return out;
}

/**
 * Merge a local plan's forced parameters over a request body.
 *
 * The protected request fields are restored from the client's body after the
 * merge, so no stored parameter can turn one plan's call into another model's
 * call or break streaming. Everything else — including a client-supplied
 * `temperature` or `reasoning_effort` — is replaced by the operator's choice,
 * because the plan exists to make the service behave the way it was configured.
 */
export function applyLocalPlanParameters<T extends Record<string, unknown>>(
  body: T,
  entry: Pick<PlanPoolEntry, "parameters">,
  surface: LocalPlanSurface,
): T {
  const forced = localPlanParametersForSurface(entry.parameters, surface);
  if (Object.keys(forced).length === 0) return body;

  const out: Record<string, unknown> = { ...body };
  for (const [key, value] of Object.entries(forced)) {
    out[key] = value;
  }
  for (const key of LOCAL_PLAN_PROTECTED_PARAMETERS) {
    if (key in body) out[key] = body[key];
  }
  return out as T;
}

/** A compact human-readable summary for a collapsed pool row. */
export function summarizeLocalPlanParameters(
  parameters: Record<string, unknown> | undefined,
): string[] {
  const params = parameters ?? {};
  const bits: string[] = [];
  if (typeof params.reasoning_effort === "string" && params.reasoning_effort.trim()) {
    bits.push(`reasoning_effort=${params.reasoning_effort.trim()}`);
  }
  if (isPlainObject(params.thinking) && typeof params.thinking.type === "string") {
    bits.push(`thinking=${params.thinking.type}`);
  }
  if (typeof params.temperature === "number") bits.push(`temperature=${params.temperature}`);
  if (typeof params.top_p === "number") bits.push(`top_p=${params.top_p}`);
  if (typeof params.max_tokens === "number") bits.push(`max_tokens=${params.max_tokens}`);
  const known = new Set(["reasoning_effort", "thinking", "temperature", "top_p", "max_tokens"]);
  const extras = Object.keys(params).filter((key) => !known.has(key));
  if (extras.length > 0) bits.push(`+${extras.length}`);
  return bits;
}

/** Editor state split out of the stored parameter object. */
export interface LocalPlanParameterDraft {
  reasoningEffort: string;
  thinkingType: string;
  temperature: string;
  topP: string;
  maxTokens: string;
  /** Everything not represented by the dedicated fields, as JSON text. */
  extraJson: string;
}

/** Read stored parameters into the editor's fields. */
export function readLocalPlanParameterDraft(
  parameters: Record<string, unknown> | undefined,
): LocalPlanParameterDraft {
  const params = parameters ?? {};
  const thinking = isPlainObject(params.thinking) ? params.thinking : null;
  const thinkingType = thinking && typeof thinking.type === "string" ? thinking.type : "";
  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === "reasoning_effort" || key === "temperature" || key === "top_p" || key === "max_tokens") {
      continue;
    }
    if (key === "thinking") {
      if (thinking) {
        const rest = Object.fromEntries(Object.entries(thinking).filter(([k]) => k !== "type"));
        if (Object.keys(rest).length > 0) extra.thinking = rest;
      }
      continue;
    }
    extra[key] = value;
  }
  const numeric = (value: unknown): string =>
    typeof value === "number" && Number.isFinite(value) ? String(value) : "";
  return {
    reasoningEffort: typeof params.reasoning_effort === "string" ? params.reasoning_effort : "",
    thinkingType,
    temperature: numeric(params.temperature),
    topP: numeric(params.top_p),
    maxTokens: numeric(params.max_tokens),
    extraJson: Object.keys(extra).length > 0 ? JSON.stringify(extra, null, 2) : "",
  };
}

/** Build the stored parameter object from the editor's fields. */
export function buildLocalPlanParameters(draft: {
  reasoningEffort: string;
  thinkingType: string;
  temperature: number | null;
  topP: number | null;
  maxTokens: number | null;
  extra: Record<string, unknown>;
}): Record<string, unknown> {
  const parameters: Record<string, unknown> = { ...draft.extra };
  const reasoning = draft.reasoningEffort.trim();
  if (reasoning) parameters.reasoning_effort = reasoning;
  if (draft.thinkingType) {
    const existing = isPlainObject(parameters.thinking) ? parameters.thinking : {};
    parameters.thinking = { ...existing, type: draft.thinkingType };
  }
  if (draft.temperature !== null) parameters.temperature = draft.temperature;
  if (draft.topP !== null) parameters.top_p = draft.topP;
  if (draft.maxTokens !== null) parameters.max_tokens = draft.maxTokens;
  return parameters;
}
