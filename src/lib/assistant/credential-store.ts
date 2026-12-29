"use client";

/**
 * src/lib/assistant/credential-store.ts
 *
 * One fetch, one truth, every panel.
 *
 * The tester page mounts two CredentialPanels and the assistant drawer mounts
 * a third. Each used to hold its own copy of the state and fetch it on mount,
 * so creating a credential in one left the others showing "you have not
 * created one" until a full page reload - which looks exactly like the create
 * button being broken.
 *
 * A store rather than a prop: the panels are siblings in different trees and in
 * different routes, so there is nowhere sensible to hoist the state to, and
 * lifting it would only move the duplication.
 *
 * Deliberately not a cache with a TTL. This is one row per user, it is only
 * ever read when a panel is on screen, and a stale answer here means the UI
 * claims a capability is unavailable when it is not.
 */
import { useEffect, useSyncExternalStore } from "react";

export interface CredentialState {
  created: boolean;
  enabled: boolean;
  createdAt: string | null;
  usable: boolean;
  /** Account-level "don't show the enable prompt again". */
  promptMuted: boolean;
  /** Closed with the close button until the key is enabled again. */
  promptClosed: boolean;
}

export const EMPTY_CREDENTIAL: CredentialState = {
  created: false,
  enabled: false,
  createdAt: null,
  usable: false,
  promptMuted: false,
  promptClosed: false,
};

type Snapshot = {
  data: CredentialState;
  /** True only after a successful fetch (or mutation); a failure never invents "not created". */
  loaded: boolean;
  /** A GET is in flight, so the data on screen may be about to change. */
  refreshing: boolean;
  /** Non-null while a mutation is in flight, so several panels agree. */
  busy: string | null;
  error: CredentialError | null;
};

/**
 * A failure, kept as its two halves rather than pre-joined into a string.
 *
 * This store has no locale — it is a module-level singleton — so it cannot turn
 * a code into a sentence. The panel can: it holds `t`. Keeping `code` and
 * `message` apart is what lets the panel resolve the code through the shared
 * `apiErrorMessage`, whose whole job is to stop English server text from
 * landing in a Chinese UI (and the reverse). The message stays as the fallback
 * for a code this build does not know.
 */
export interface CredentialError {
  code?: string;
  message?: string;
}

let snapshot: Snapshot = {
  data: EMPTY_CREDENTIAL,
  loaded: false,
  refreshing: false,
  busy: null,
  error: null,
};
const listeners = new Set<() => void>();

/**
 * Ordering tokens for the two writers of this snapshot.
 *
 * A GET and a mutation can be in flight together: the assistant page starts a
 * GET on mount, the user presses 一键启用 before it answers, and the POST comes
 * back first. The older GET then landed second and overwrote "created" with
 * "not created" — the banner the user had just dismissed came straight back
 * and stayed, because `loaded` was already true and nothing fetched again.
 *
 * So every GET carries the refresh number and the mutation epoch it started
 * under, and a result is written only if neither has moved since. Mutations
 * bump the epoch before sending and always win over an older read.
 */
let refreshSeq = 0;
let mutationEpoch = 0;
let inFlight: Promise<void> | null = null;

/** Broadcast key so a mutation in one tab wakes the others. */
const REVISION_KEY = "relayab.assistant.credential.rev";

function publish(next: Partial<Snapshot>): void {
  snapshot = { ...snapshot, ...next };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Stable identity, so useSyncExternalStore does not resubscribe every render. */
function getSnapshot(): Snapshot {
  return snapshot;
}

function readError(res: Response, body: unknown): CredentialError {
  const error = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  const code = typeof error?.code === "string" ? error.code : undefined;
  const message = typeof error?.message === "string" ? error.message : undefined;
  // A bare code still says more than a status line, so it is the last resort
  // before the status itself. `apiErrorMessage` prefers it over the message,
  // which is the whole point: the code is what gets localized.
  return { code, message: message ?? code ?? `HTTP ${res.status}` };
}

/**
 * Read the server's answer, but never let an old read overwrite a newer one.
 *
 * A failed read keeps the last known state instead of replacing it with
 * EMPTY_CREDENTIAL: "the request failed" is not "you have no credential", and
 * treating it as such is what made the assistant claim the key was missing
 * during a blip. Only a first read that has never succeeded leaves `loaded`
 * false, so the UI stays silent rather than showing a false warning.
 */
export async function refreshCredentialState(): Promise<void> {
  const seq = ++refreshSeq;
  const epochAtStart = mutationEpoch;
  publish({ refreshing: true });
  let superseded = false;
  try {
    const res = await fetch("/api/assistant/credentials", { cache: "no-store" });
    const json = (await res.json().catch(() => null)) as { data?: CredentialState } | null;
    if (seq !== refreshSeq || epochAtStart !== mutationEpoch) {
      superseded = true;
      return;
    }
    if (res.ok && json?.data) publish({ data: json.data, loaded: true, error: null });
    else publish({ error: readError(res, json) });
  } catch (err) {
    if (seq !== refreshSeq || epochAtStart !== mutationEpoch) {
      superseded = true;
      return;
    }
    // A thrown fetch has no code — there was no response to read one from.
    publish({
      error: { message: err instanceof Error ? err.message : String(err) },
    });
  } finally {
    // Only the newest read owns the refreshing flag; an older one finishing
    // late must not clear the spinner of the read that replaced it.
    if (!superseded && seq === refreshSeq) publish({ refreshing: false });
  }
}

/**
 * Start a read unless one is already running.
 *
 * Called on every mount: a module-level singleton survives client-side
 * navigation and a log-out/log-in in the same tab, so "loaded once per page
 * lifetime" meant a state fetched on one screen was taken as truth on every
 * later screen even after the account changed. A fresh mount is exactly the
 * moment the server's answer is worth asking for again.
 */
export function ensureCredentialLoaded(): void {
  if (inFlight) return;
  inFlight = refreshCredentialState().finally(() => {
    inFlight = null;
  });
}

export type CredentialAction =
  | "create"
  | "enable"
  | "disable"
  | "rotate"
  | "remove"
  | "mute_prompt"
  | "close_prompt";

/**
 * Apply a change and tell every mounted panel about it.
 *
 * The response is written into the store directly rather than fetched again,
 * so the panel that made the change and the ones that did not all settle on the
 * same answer in the same tick. The mutation epoch is bumped before the
 * request leaves so any GET already in flight cannot overwrite this answer when
 * it arrives afterwards.
 */
export async function mutateCredential(action: CredentialAction): Promise<boolean> {
  mutationEpoch += 1;
  publish({ busy: action, error: null });
  // Any GET still in flight is now superseded; its finally will not clear
  // this flag, so clear it here or the store would stay "refreshing" forever.
  if (snapshot.refreshing) publish({ refreshing: false });
  try {
    const res = await fetch("/api/assistant/credentials", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const json = (await res.json().catch(() => null)) as { data?: CredentialState } | null;
    if (!res.ok || !json?.data) {
      publish({ error: readError(res, json) });
      return false;
    }
    publish({ data: json.data, loaded: true, error: null });
    try {
      localStorage.setItem(REVISION_KEY, String(Date.now()));
    } catch {
      // Private mode or a full quota: cross-tab wake-up is best effort.
    }
    return true;
  } catch (err) {
    publish({ error: { message: err instanceof Error ? err.message : String(err) } });
    return false;
  } finally {
    publish({ busy: null });
  }
}

export function useCredentialStore(): Snapshot & {
  refresh: () => void;
  mutate: (action: CredentialAction) => Promise<boolean>;
} {
  const value = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // An effect, not render: kicking off a fetch while rendering is a side
  // effect in the render phase, which React is right to complain about and
  // which double-fires under StrictMode.
  useEffect(() => {
    ensureCredentialLoaded();
    /**
     * Re-read when the tab becomes active again, comes back online, or another
     * tab changes the credential.
     *
     * One GET on each of these is cheap, and they are the events that can tell
     * this page somebody else (or another tab, or the network) changed the row.
     */
    const refreshIfIdle = () => {
      if (document.visibilityState === "visible") ensureCredentialLoaded();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === REVISION_KEY) refreshIfIdle();
    };
    window.addEventListener("focus", refreshIfIdle);
    window.addEventListener("online", refreshIfIdle);
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", refreshIfIdle);
    return () => {
      window.removeEventListener("focus", refreshIfIdle);
      window.removeEventListener("online", refreshIfIdle);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", refreshIfIdle);
    };
  }, []);

  return {
    ...value,
    refresh: () => void refreshCredentialState(),
    mutate: mutateCredential,
  };
}

/** Test-only: put the module singleton back to its first-load state. */
export function __resetCredentialStoreForTest(): void {
  refreshSeq = 0;
  mutationEpoch = 0;
  inFlight = null;
  snapshot = {
    data: EMPTY_CREDENTIAL,
    loaded: false,
    refreshing: false,
    busy: null,
    error: null,
  };
  listeners.clear();
}

/** Test-only: read the current snapshot without mounting a hook. */
export function __getCredentialStoreSnapshotForTest(): Snapshot {
  return snapshot;
}
