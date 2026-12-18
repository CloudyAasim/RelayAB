/**
 * src/lib/plans/pool.ts
 *
 * Which pool entry a local plan's next request goes to.
 *
 * The rotation is smooth weighted round-robin (the same idea as nginx's
 * `smooth` method): every request adds each eligible entry's weight to its
 * running score, takes the highest score, and subtracts the total weight from
 * the winner. Equal weights give plain alternation; 3:1 spreads the heavier
 * entry evenly through the sequence instead of sending three calls in a row
 * and then one. A translation plugin fires a page's chunks as a burst of
 * parallel requests, so clumping would be a burst on one provider — the exact
 * thing this exists to avoid.
 *
 * State is per plan and keyed by the entry id, never by the model name: two
 * providers serving the same client model are two entries with two ids, and
 * each has to keep its own turn. Ids are stable across saves, so editing a
 * weight does not reset the sequence.
 *
 * The map lives in this process. A multi-instance deployment rotates per
 * instance rather than globally, which still balances a burst across
 * instances and needs no shared lock; the pick itself is synchronous, so
 * concurrent requests cannot interleave inside it.
 */
import type { PlanPoolEntry } from "./types";

const cursors = new Map<string, Map<string, number>>();

/**
 * Pick the next entry from `usable`, which the caller has already narrowed to
 * entries whose provider exists, serves the requested surface and maps the
 * entry's model.
 *
 * A weight of 0 (or less) parks an entry: it stays in the pool but is never
 * picked. If every usable entry is parked — a hand-edited row, since the
 * admin API refuses to save one — the first usable entry is used rather than
 * failing every call.
 */
export function pickPoolEntry(
  planId: string,
  pool: readonly PlanPoolEntry[],
  usable: readonly PlanPoolEntry[],
): PlanPoolEntry | null {
  if (usable.length === 0) return null;

  const positive = usable.filter((entry) => entry.weight > 0);
  if (positive.length === 0) return usable[0];

  let state = cursors.get(planId);
  if (!state) {
    state = new Map();
    cursors.set(planId, state);
  }
  // Drop entries that left the pool so a shrinking pool cannot grow the map.
  const live = new Set(pool.map((entry) => entry.id));
  for (const id of state.keys()) {
    if (!live.has(id)) state.delete(id);
  }

  const total = positive.reduce((sum, entry) => sum + entry.weight, 0);
  let best = positive[0];
  let bestScore = -Infinity;
  for (const entry of positive) {
    const score = (state.get(entry.id) ?? 0) + entry.weight;
    state.set(entry.id, score);
    if (score > bestScore) {
      bestScore = score;
      best = entry;
    }
  }
  state.set(best.id, (state.get(best.id) ?? 0) - total);
  return best;
}

/** Forget rotation state (tests, or a plan recreated under the same id). */
export function resetPoolRotation(planId?: string): void {
  if (planId === undefined) cursors.clear();
  else cursors.delete(planId);
}
