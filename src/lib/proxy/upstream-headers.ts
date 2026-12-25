/**
 * src/lib/proxy/upstream-headers.ts
 *
 * The headers one upstream call carries.
 *
 * Provider-level `headers` existed in the editor and schema but were never
 * attached by the proxy, so a vendor that needs `api-version` or a fixed
 * `anthropic-version` failed with an unexplained 400/404. Passthrough mode
 * also has to keep the protocol's own beta headers — Anthropic's
 * `anthropic-beta`, OpenAI's `OpenAI-Beta` — because half the vendor features
 * are gated behind them.
 *
 * The merge order is fixed: defaults (content type + auth carrier), then the
 * safe client headers, then provider-configured headers. The operator's
 * explicit headers win, and credentials from the client never travel: only the
 * allowlisted negotiation headers are read from the incoming request.
 */
import type { Provider } from "../db/types";

/** Client headers that describe the protocol feature set, not credentials. */
const CLIENT_HEADERS: ReadonlyArray<{ lower: string; name: string }> = [
  { lower: "openai-beta", name: "OpenAI-Beta" },
  { lower: "openai-organization", name: "OpenAI-Organization" },
  { lower: "openai-project", name: "OpenAI-Project" },
  { lower: "anthropic-beta", name: "anthropic-beta" },
  { lower: "anthropic-version", name: "anthropic-version" },
];

function setHeader(target: Record<string, string>, name: string, value: string): void {
  const lower = name.toLowerCase();
  for (const existing of Object.keys(target)) {
    if (existing.toLowerCase() === lower) delete target[existing];
  }
  target[name] = value;
}

function headerRecord(
  headers: Headers | Record<string, string> | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (typeof (headers as Headers).forEach === "function") {
    (headers as Headers).forEach((value, name) => setHeader(out, name, value));
    return out;
  }
  for (const [name, value] of Object.entries(headers as Record<string, string>)) {
    if (typeof value === "string") setHeader(out, name, value);
  }
  return out;
}

function getHeader(
  headers: Headers | Record<string, string> | undefined,
  name: string,
): string | null {
  if (!headers) return null;
  if (typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(name);
  }
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers as Record<string, string>)) {
    if (key.toLowerCase() === lower) return value;
  }
  return null;
}

export function upstreamHeaders(args: {
  defaults: Record<string, string>;
  provider?: Pick<Provider, "headers">;
  client?: Headers | Record<string, string>;
}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(args.defaults)) setHeader(out, name, value);
  for (const header of CLIENT_HEADERS) {
    const value = getHeader(args.client, header.lower);
    if (value) setHeader(out, header.name, value);
  }
  for (const [name, value] of Object.entries(headerRecord(args.provider?.headers))) {
    if (value) setHeader(out, name, value);
  }
  return out;
}
