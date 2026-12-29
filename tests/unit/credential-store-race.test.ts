/**
 * tests/unit/credential-store-race.test.ts
 *
 * The assistant credential banner used to come back after the key had been
 * enabled: a GET started on mount was still in flight when the user pressed
 * 一键启用, the POST answered first, and the older GET landed afterwards and
 * overwrote `created: true` with `created: false`. `loaded` was already true,
 * so nothing fetched again and the banner stayed on screen.
 *
 * These pin the three rules that fix it: an older read never overwrites a
 * newer mutation, a failed read never invents "not created", and a fresh mount
 * always asks the server again (the singleton survives navigation and account
 * changes in the same tab).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  __getCredentialStoreSnapshotForTest,
  __resetCredentialStoreForTest,
  ensureCredentialLoaded,
  mutateCredential,
  refreshCredentialState,
} from "@/lib/assistant/credential-store";

function jsonResponse(data: unknown, ok = true, status = 200): Response {
  return new Response(JSON.stringify(ok ? { ok: true, data } : data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const ENABLED = {
  created: true,
  enabled: true,
  createdAt: "2026-12-20T05:50:11.526Z",
  usable: true,
  promptMuted: false,
  promptClosed: false,
};

const MISSING = {
  created: false,
  enabled: false,
  createdAt: null,
  usable: false,
  promptMuted: false,
  promptClosed: false,
};

beforeEach(() => {
  __resetCredentialStoreForTest();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("credential store ordering", () => {
  it("a slow GET cannot overwrite a mutation that answered first", async () => {
    let resolveGet!: (res: Response) => void;
    const getPromise = new Promise<Response>((resolve) => {
      resolveGet = resolve;
    });
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return Promise.resolve(jsonResponse(ENABLED));
      return getPromise;
    });
    vi.stubGlobal("fetch", fetchMock);

    const pendingGet = refreshCredentialState();
    const ok = await mutateCredential("create");
    expect(ok).toBe(true);
    expect(__getCredentialStoreSnapshotForTest().data.created).toBe(true);

    // The stale read answers now, with the state from before the creation.
    resolveGet(jsonResponse(MISSING));
    await pendingGet;

    const snap = __getCredentialStoreSnapshotForTest();
    expect(snap.data.created).toBe(true);
    expect(snap.data.enabled).toBe(true);
    expect(snap.refreshing).toBe(false);
  });

  it("a failed refresh keeps the last known state instead of resetting to missing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(ENABLED)));
    await refreshCredentialState();
    expect(__getCredentialStoreSnapshotForTest().data.created).toBe(true);

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
    await refreshCredentialState();

    const snap = __getCredentialStoreSnapshotForTest();
    expect(snap.loaded).toBe(true);
    expect(snap.data.created).toBe(true);
    expect(snap.data.enabled).toBe(true);
    expect(snap.error?.message).toContain("network down");
  });

  it("a first read that fails leaves the state unknown, not 'not created'", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await refreshCredentialState();

    const snap = __getCredentialStoreSnapshotForTest();
    expect(snap.loaded).toBe(false);
    expect(snap.error?.message).toContain("offline");
  });

  it("a failed mutation keeps the existing state", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(ENABLED)));
    await refreshCredentialState();

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({ error: { code: "server_error", message: "boom" } }, false, 500),
      ),
    );
    const ok = await mutateCredential("disable");

    expect(ok).toBe(false);
    const snap = __getCredentialStoreSnapshotForTest();
    expect(snap.data.enabled).toBe(true);
    expect(snap.error?.code).toBe("server_error");
    expect(snap.busy).toBeNull();
  });

  it("a fresh mount asks the server again instead of trusting the loaded singleton", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(MISSING));
    vi.stubGlobal("fetch", fetchMock);

    ensureCredentialLoaded();
    await vi.waitFor(() =>
      expect(__getCredentialStoreSnapshotForTest().loaded).toBe(true),
    );

    // Same tab, another page (or another account): loaded is already true.
    fetchMock.mockResolvedValue(jsonResponse(ENABLED));
    ensureCredentialLoaded();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
      expect(__getCredentialStoreSnapshotForTest().data.created).toBe(true),
    );
  });
});
