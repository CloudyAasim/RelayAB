/**
 * src/lib/plans/proxy.ts
 *
 * Verbatim forwarding for subscription plans.
 *
 * A plan speaks its vendor's own protocol: MiniMax Code talks Anthropic
 * Messages to `/anthropic/v1/messages`, an OpenAI-shaped SDK talks
 * `/v1/chat/completions`, a voice client talks `/v1/t2a_v2`. There is no
 * surface table here and no translation — whatever path the client asks for is
 * appended to the plan's base URL and sent as-is, so every endpoint the vendor
 * documents (text, Anthropic, OpenAI, speech, ...) works without RelayAB
 * knowing about it.
 *
 * Two things are deliberately *not* passed through:
 *   - the relay's own credential, in any of the shapes a client may present it;
 *   - the vendor's upstream errors, which are returned untouched so a client
 *     sees exactly what the plan's quota state actually is.
 *
 * Both `Authorization: Bearer` and `x-api-key` are set on the way out. MiniMax
 * accepts either per endpoint, and setting both means a client that only ever
 * sends one of them still reaches the right surface with the plan's credential
 * rather than its own relay key.
 */
import { decryptSecret } from "@/lib/crypto/secrets";
import type { Plan } from "./types";

export interface PlanTarget {
  url: URL;
}

/** Headers a proxy must not copy through to the vendor. */
const REQUEST_DROP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
  // Every shape a relay credential can arrive in. These are replaced below, not
  // forwarded — leaking `sk-relay-...` to the vendor would also be a billing
  // signal and, worse, a valid key in a third party's logs.
  "authorization",
  "x-api-key",
  "x-goog-api-key",
  "cookie",
]);

/** Query params that carry a credential rather than vendor semantics. */
const CREDENTIAL_QUERY = new Set(["api_key", "key"]);

/** A path segment that could escape the plan origin. */
function assertSafeSuffix(suffix: string): void {
  if (!suffix.startsWith("/")) throw new Error("plan path must start with /");
  // `..` in any spelling: the WHATWG URL parser normalizes percent-encoded
  // forms too, so checking only the literal one would still let a path climb.
  if (/\.\.|%2e|%2f|%5c/i.test(suffix)) {
    throw new Error("plan path may not contain traversal segments");
  }
  for (const segment of suffix.split("/").slice(1)) {
    if (segment === "" || segment.includes("\\") || segment.includes("\0")) {
      throw new Error("plan path may not contain an empty segment");
    }
  }
}

/**
 * Resolve the vendor URL for a plan call.
 *
 * The suffix arrives raw (Next hands back decoded segments), so it is appended
 * to the plan's base path rather than built from `params` — a vendor path may
 * contain `:` or dots, and re-encoding it would change which endpoint is
 * called. Anything that could leave the plan's origin is refused.
 */
export function resolvePlanTarget(args: {
  plan: Plan;
  /** The request path after the plan segment, e.g. `/anthropic/v1/messages`. */
  suffix: string;
  search: URLSearchParams;
}): PlanTarget {
  const { plan, suffix, search } = args;
  assertSafeSuffix(suffix);

  const base = new URL(plan.baseUrl);
  const url = new URL(`${base.pathname.replace(/\/$/, "")}${suffix}`, base.origin);
  if (url.origin !== base.origin) throw new Error("plan path escapes the plan origin");

  // The client's query string is the vendor's query string, minus credentials.
  for (const [key, value] of search.entries()) {
    if (CREDENTIAL_QUERY.has(key.toLowerCase())) continue;
    url.searchParams.append(key, value);
  }
  return { url };
}

/**
 * Headers for the vendor call: the plan's credential in both shapes, and every
 * business header the client sent (`content-type`, `anthropic-version`,
 * `anthropic-beta`, `accept`, ...) carried through untouched.
 */
export function planRequestHeaders(args: { plan: Plan; incoming: Headers }): Headers {
  const { plan, incoming } = args;
  const headers = new Headers();
  for (const [key, value] of incoming.entries()) {
    if (REQUEST_DROP.has(key.toLowerCase())) continue;
    headers.set(key, value);
  }

  const credential = decryptSecret(plan.encryptedApiKey);
  headers.set("Authorization", `Bearer ${credential}`);
  headers.set("x-api-key", credential);
  return headers;
}
