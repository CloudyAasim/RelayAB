/**
 * src/lib/assistant/secure-key-cleanup.ts
 *
 * Daily UTC 00:00 sweep for assistant secure keys that outlived their one-hour
 * lifetime. The scheduler is process-local because the deployment is a single
 * Node process; timers are unref'd so they never keep a test or a shutdown
 * alive. A sweep also runs at startup as a catch-up for time the process was
 * down.
 */
import { cleanupExpiredSecureKeys, nextUtcMidnight } from "../db/assistant-secure-keys";

const GLOBAL_KEY = "__relayabSecureKeyCleanup";

interface CleanupRegistry {
  timer: ReturnType<typeof setTimeout> | null;
  started: boolean;
}

function registry(): CleanupRegistry {
  const root = globalThis as unknown as Record<string, unknown>;
  const existing = root[GLOBAL_KEY];
  if (existing && typeof existing === "object") return existing as CleanupRegistry;
  const created: CleanupRegistry = { timer: null, started: false };
  root[GLOBAL_KEY] = created;
  return created;
}

function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  (timer as unknown as { unref?: () => void }).unref?.();
}

/** Milliseconds from `now` until the next UTC midnight. */
export function msUntilNextUtcMidnight(now = new Date()): number {
  return Math.max(0, nextUtcMidnight(now).getTime() - now.getTime());
}

function scheduleNext(now = new Date()): void {
  const state = registry();
  if (state.timer) clearTimeout(state.timer);
  const delay = msUntilNextUtcMidnight(now);
  state.timer = setTimeout(() => {
    void runSecureKeyCleanup();
    // After the first midnight fire, schedule the following one from the new
    // wall clock (handles DST-free UTC and any drift in the timer).
    scheduleNext(new Date());
  }, delay);
  unrefTimer(state.timer);
}

/** Delete every secure key whose one-hour lifetime has passed. */
export async function runSecureKeyCleanup(now = new Date()): Promise<number> {
  try {
    const removed = await cleanupExpiredSecureKeys(now);
    if (removed > 0) {
      console.log(`[relayab] removed ${removed} expired assistant secure key(s)`);
    }
    return removed;
  } catch (err) {
    console.error("[relayab] assistant secure key cleanup failed:", err);
    return 0;
  }
}

/**
 * Start the daily sweep once per process. Safe to call from instrumentation on
 * every boot; a second call is a no-op.
 */
export function startSecureKeyCleanup(now = new Date()): void {
  const state = registry();
  if (state.started) return;
  state.started = true;
  // Catch-up sweep for anything that expired while the process was down.
  void runSecureKeyCleanup(now);
  scheduleNext(now);
}

/** Test-only: stop the timer and allow a fresh start. */
export function __resetSecureKeyCleanupForTest(): void {
  const state = registry();
  if (state.timer) clearTimeout(state.timer);
  state.timer = null;
  state.started = false;
}
