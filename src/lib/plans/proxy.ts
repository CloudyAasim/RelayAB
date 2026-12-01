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
 * The header policy is the one written down in `docs/套餐透传协议/README.md`,
 * which is also what the admin reference renders. Three rules there decide the
 * shape of `planRequestHeaders`, and each of them exists because the vendor
 * rejects the request without it:
 *
 *   - `Authorization: Bearer` is mandatory and is always set from the plan;
 *   - the plain API also accepts `x-api-key`, which is set as well so clients
 *     that only speak that shape work unchanged;
 *   - MiniMax routing may look at the client's `User-Agent`; a plain SDK never
 *     sends one, so a default fills the gap.
 */
import { decryptSecret } from "@/lib/crypto/secrets";
import {
  normalizeHost,
  selectUpstream,
  upstreamsOf,
  type Plan,
  type PlanUpstream,
} from "./types";

export interface PlanTarget {
  url: URL;
  /** The row of the plan's upstream table this request was routed through. */
  upstream: PlanUpstream;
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
  // Set by whatever proxy sat in front of us, describing *our* hop rather than
  // the vendor's. Forwarding them would hand the vendor a Host and a client
  // address we did not author, and the protocol's rule is that the gateway
  // consumes them — it is the one that knows the real target — not that it
  // relays them.
  "x-forwarded-host",
  "x-forwarded-for",
  "x-forwarded-proto",
]);

/** Query params that carry a credential rather than vendor semantics. */
const CREDENTIAL_QUERY = new Set(["api_key", "key"]);

/**
 * MiniMax's own hosts, in every spelling the vendor publishes: `.io` for the
 * international site, `.com` (on `minimaxi`) for the mainland one, and the
 * older `.cn` / `.minimax` pair still used by some clients.
 */
const MINIMAX_HOST = /(^|\.)minimaxi?\.(cn|io|com)$/i;

function isMiniMaxHost(url: URL): boolean {
  return MINIMAX_HOST.test(url.hostname);
}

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
 * `host` is the gateway Host the client dialled. It decides *which* of the
 * plan's upstreams answers — a deployment may bind several vendor surfaces to
 * different domains, and each wants its own base URL. A host that matches no
 * upstream is refused by name rather than silently served by the wrong account,
 * because the client would only see the vendor's 404/401.
 *
 * The suffix arrives raw (Next hands back decoded segments), so it is appended
 * to the chosen upstream's base path rather than built from `params` — a vendor
 * path may contain `:` or dots, and re-encoding it would change which endpoint
 * is called. Anything that could leave that origin is refused.
 */
export function resolvePlanTarget(args: {
  plan: Plan;
  /** The request path, e.g. `/anthropic/v1/messages`. */
  suffix: string;
  search: URLSearchParams;
  /** The inbound Host; absent for caller-side probes, which pick the default. */
  host?: string | null;
}): PlanTarget {
  const { plan, suffix, search, host } = args;
  const upstreams = upstreamsOf(plan);
  const upstream = selectUpstream(upstreams, host);
  if (!upstream) {
    const known = upstreams
      .map((u) => normalizeHost(u.host))
      .filter(Boolean)
      .join(", ");
    throw new Error(
      `plan '${plan.name}' has no upstream for host '${normalizeHost(host)}'` +
        (known ? `; it is bound to ${known}` : "; it has no host-bound upstream"),
    );
  }
  assertSafeSuffix(suffix);

  const base = new URL(upstream.baseUrl);
  const url = new URL(`${base.pathname.replace(/\/$/, "")}${suffix}`, base.origin);
  if (url.origin !== base.origin) throw new Error("plan path escapes the plan origin");

  // The client's query string is the vendor's query string, minus credentials.
  for (const [key, value] of search.entries()) {
    if (CREDENTIAL_QUERY.has(key.toLowerCase())) continue;
    url.searchParams.append(key, value);
  }
  return { url, upstream };
}

/**
 * Headers for the vendor call: the plan's credential, and every business header
 * the client sent (`content-type`, `anthropic-version`, `anthropic-beta`,
 * `accept`, ...) carried through untouched.
 *
 * The plain API accepts both `Authorization` and `x-api-key`, so both are set:
 * clients come in both shapes, and the vendor tolerates the pair. The Mavis
 * gateway (`agent.minimax.*`) is deliberately not supported — it answers OAuth
 * session tokens only, so no plan credential can be sent to it.
 */
export function planRequestHeaders(args: {
  plan: Plan;
  incoming: Headers;
  /** The resolved vendor URL, from `resolvePlanTarget`. */
  target: URL;
}): Headers {
  const { plan, incoming, target } = args;
  const headers = new Headers();
  for (const [key, value] of incoming.entries()) {
    if (REQUEST_DROP.has(key.toLowerCase())) continue;
    headers.set(key, value);
  }

  const credential = decryptSecret(plan.encryptedApiKey);
  headers.set("Authorization", `Bearer ${credential}`);

  // The Anthropic surface accepts `x-api-key` and is what clients that only
  // speak that shape expect.
  headers.set("x-api-key", credential);

  // MiniMax Code's own requests carry these; a request from a plain SDK does
  // not, and the vendor's routing may look for them. A client that sent its own
  // value keeps it — we fill gaps, we do not rewrite.
  if (isMiniMaxHost(target) && !headers.has("user-agent")) {
    headers.set("User-Agent", "MiniMaxAgent");
  }

  return headers;
}