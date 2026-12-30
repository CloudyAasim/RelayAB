/**
 * src/instrumentation.ts
 *
 * Startup hooks for the Node runtime.
 *
 * The gateway serves ordinary HTTP/SSE through `next start`; there is no
 * WebSocket upgrade path anymore, so the custom server and its instrumentation
 * bridge are gone.
 */
export async function register(): Promise<void> {
  // The positive form on purpose: `process.env.NEXT_RUNTIME` is replaced at
  // build time, so the edge bundle drops this branch and does not reach for
  // Node-only transport code.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    /**
     * Before anything can make an upstream call.
     *
     * Node's `fetch` is undici, and undici ships 300-second `headersTimeout` /
     * `bodyTimeout` defaults. They are neither the vendor's limit nor this
     * deployment's; they silently killed any generation slower than five
     * minutes, and the failure read exactly like an upstream timeout. The relay
     * owns that deadline (`limits.timeoutMs` per spec); the transport must not
     * invent one (`lib/http/transport.ts`).
     */
    const { installTransportTimeouts } = await import("@/lib/http/transport");
    installTransportTimeouts();

    // Temporary assistant secure keys live at most one hour. Sweep at startup
    // (catch-up for downtime) and again every UTC 00:00.
    const { startSecureKeyCleanup } = await import("@/lib/assistant/secure-key-cleanup");
    startSecureKeyCleanup();
  }
}
