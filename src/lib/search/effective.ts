/**
 * src/lib/search/effective.ts
 *
 * What one stored provider row actually says.
 *
 * A row's **spec** is the whole truth: it says which endpoint, which
 * parameters, how the answer is read. The row's address overrides the spec's
 * own default, because the row is what the operator edits. Rows without a
 * valid spec cannot answer and are skipped rather than guessed at.
 */
import { parseSearchSpec, type SearchSpec } from "./spec";
import { specDrift, type SpecDrift } from "./drift";

export interface SearchProviderLike {
  kind: string;
  baseUrl: string;
  /** The row's own spec. Required for the row to answer. */
  spec?: SearchSpec | null;
}

export interface EffectiveSearchConfig {
  /** The spec that describes the request. */
  spec: SearchSpec;
  /** The service root the spec's path is appended to. */
  baseUrl: string;
  /**
   * The address the operator chose, when they chose one.
   *
   * Null when the vendor's own default is in use. The difference matters for
   * what the panel shows: an operator's address (a self-hosted instance's
   * internal hostname, a proxy) is worth showing an administrator, and a
   * vendor's public default is not.
   */
  operatorAddress: string | null;
  /** The template this came from, when there is one. */
  templateId: string | null;
  /** How the stored copy compares to that template. */
  drift: SpecDrift;
}

/**
 * The effective configuration of one row, or null when the row cannot speak.
 *
 * Null means "this row cannot produce a request": no spec, a corrupt spec, or
 * no address to talk to. The caller skips it, which is what the resolver does
 * with an unusable row — an unusable row is skipped, not a reason for every
 * search to fail.
 */
export function effectiveSearchConfig(row: SearchProviderLike): EffectiveSearchConfig | null {
  if (!row.spec) return null;
  const parsed = parseSearchSpec(row.spec);
  if (!parsed.ok) return null;
  const own = row.baseUrl.trim();
  const baseUrl = own || parsed.spec.baseUrl?.trim() || "";
  if (!baseUrl) return null;
  return {
    spec: parsed.spec,
    baseUrl,
    // A row with a spec named its own address, so it is the operator's.
    operatorAddress: own || parsed.spec.baseUrl?.trim() || null,
    templateId: parsed.spec.vendor ?? null,
    drift: specDrift(parsed.spec),
  };
}

/**
 * The address a request actually goes to, for the panel and for a test.
 *
 * Shown to an operator so that "which URL does this row talk to" is a thing
 * they can read rather than a thing they have to infer from a protocol.
 */
export function effectiveEndpoint(config: EffectiveSearchConfig): string {
  const path = config.spec.transport.path;
  if (!path) return config.baseUrl;
  return `${config.baseUrl.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}
