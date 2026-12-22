/**
 * src/lib/realtime/url.ts
 *
 * Parsing and validating the upstream WebSocket address configured on a
 * provider for Realtime passthrough. Accepts ws/wss directly, and folds
 * http/https to the matching ws/wss scheme so operators can paste an API base
 * URL without rewriting it by hand.
 */
export function normalizeRealtimeUrl(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol === "https:") url.protocol = "wss:";
  else if (url.protocol === "http:") url.protocol = "ws:";
  if (url.protocol !== "wss:" && url.protocol !== "ws:") return null;
  if (!url.hostname) return null;
  return url.toString();
}

export function realtimeUrlProblem(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  return normalizeRealtimeUrl(value)
    ? null
    : "realtimeUrl must be a ws://, wss://, http:// or https:// URL";
}
