/**
 * tests/unit/plans-local-pool.test.ts
 *
 * The rotation a local plan spreads its requests over.
 *
 * The case that matters most is two providers serving the *same* client model:
 * their entries share a model name but are two separate turns, and neither may
 * shadow the other. The rest pins weighted fairness and the parked (weight 0)
 * behaviour.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { pickPoolEntry, resetPoolRotation } from "@/lib/plans/pool";
import type { PlanPoolEntry } from "@/lib/plans/types";

function entry(id: string, model: string, weight = 1): PlanPoolEntry {
  return { id, providerId: `prov-${id}`, model, weight };
}

function pickN(pool: PlanPoolEntry[], n: number, planId = "p1"): string[] {
  return Array.from({ length: n }, () => pickPoolEntry(planId, pool, pool)?.id ?? "none");
}

describe("pickPoolEntry", () => {
  beforeEach(() => {
    resetPoolRotation();
  });

  it("alternates equal-weight entries", () => {
    const pool = [entry("a", "deepseek-chat"), entry("b", "deepseek-chat")];
    expect(pickN(pool, 6)).toEqual(["a", "b", "a", "b", "a", "b"]);
  });

  it("keeps two providers serving the same model as separate turns", () => {
    // Same model name, different provider, different entry id: a rotation
    // keyed by model name would send everything to one of them.
    const pool = [
      { id: "e1", providerId: "deepseek", model: "deepseek-chat", weight: 1 },
      { id: "e2", providerId: "glm", model: "deepseek-chat", weight: 1 },
    ];
    const picks = pickN(pool, 4);
    expect(new Set(picks).size).toBe(2);
    expect(picks).toEqual(["e1", "e2", "e1", "e2"]);
  });

  it("spreads a 3:1 weighting smoothly rather than in runs", () => {
    const pool = [entry("heavy", "m", 3), entry("light", "m", 1)];
    expect(pickN(pool, 8)).toEqual([
      "heavy",
      "heavy",
      "light",
      "heavy",
      "heavy",
      "heavy",
      "light",
      "heavy",
    ]);
  });

  it("never picks a parked entry (weight 0) while another is active", () => {
    const pool = [entry("parked", "m", 0), entry("live", "m", 1)];
    expect(pickN(pool, 4)).toEqual(["live", "live", "live", "live"]);
  });

  it("falls back to the first usable entry when every entry is parked", () => {
    const pool = [entry("a", "m", 0), entry("b", "m", 0)];
    expect(pickN(pool, 3)).toEqual(["a", "a", "a"]);
  });

  it("only considers entries the caller marked usable", () => {
    const pool = [entry("a", "m"), entry("b", "m")];
    const usable = [pool[1]];
    expect(Array.from({ length: 4 }, () => pickPoolEntry("p1", pool, usable)?.id)).toEqual([
      "b",
      "b",
      "b",
      "b",
    ]);
  });

  it("returns null when nothing is usable", () => {
    expect(pickPoolEntry("p1", [entry("a", "m")], [])).toBeNull();
  });

  it("rotates independently per plan", () => {
    const pool = [entry("a", "m"), entry("b", "m")];
    expect(pickPoolEntry("p1", pool, pool)?.id).toBe("a");
    expect(pickPoolEntry("p2", pool, pool)?.id).toBe("a");
    expect(pickPoolEntry("p1", pool, pool)?.id).toBe("b");
    expect(pickPoolEntry("p2", pool, pool)?.id).toBe("b");
  });

  it("drops state for entries removed from the pool", () => {
    const pool = [entry("a", "m"), entry("b", "m")];
    expect(pickPoolEntry("p1", pool, pool)?.id).toBe("a");
    // Remove `a`; only `b` remains and it must be picked.
    const shrunk = [pool[1]];
    expect(pickPoolEntry("p1", shrunk, shrunk)?.id).toBe("b");
    // Re-adding a fresh `a` starts it from zero rather than from stale state.
    expect(pickPoolEntry("p1", pool, pool)?.id).toBe("b");
  });
});
