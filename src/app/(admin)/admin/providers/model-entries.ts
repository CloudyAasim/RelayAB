/**
 * src/app/(admin)/admin/providers/model-entries.ts
 *
 * The shape the picker shows, and the one place a fetch answer becomes it.
 *
 * `POST /api/admin/providers/[id]/models` used to answer with bare ids while the
 * picker read `entry.id` off the typed shape — so every row rendered `undefined`
 * and the modal looked empty even though the count in its own description was
 * right. A `string[]` cast to the picker's type does not fail; it renders blanks,
 * which is why every assertion in the repository passed on a picker with ten
 * nameless checkboxes in it.
 *
 * Both discovery routes now answer with whole entries. This is the one place a
 * response is normalised into the picker's rows, and it is deliberately total:
 * a bare id list from a stale server still becomes one readable row per model,
 * and a row with no id at all is dropped rather than shown as a blank line.
 */

export interface PickedEntry {
  id: string;
  contextLength?: number;
  maxOutputTokens?: number;
  reasoningLevels?: string[];
}

function positiveInt(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.trunc(value);
}

/**
 * Turn whatever a fetch answered into picker rows.
 *
 * Strings are accepted on purpose: the contract was `string[]` for long enough
 * that a response still in flight, a cached payload or a mock can be one, and
 * casting it is precisely the bug this replaces. Duplicates collapse to the
 * first one — the picker keys its rows on the id, and two rows with the same key
 * is a React warning and a checkbox that toggles the wrong line.
 */
export function toPickedEntries(raw: unknown): PickedEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: PickedEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    let entry: PickedEntry | null = null;
    if (typeof item === "string") {
      const id = item.trim();
      if (id) entry = { id };
    } else if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      const id = typeof record.id === "string" ? record.id.trim() : "";
      if (id) {
        const next: PickedEntry = { id };
        const contextLength = positiveInt(record.contextLength);
        const maxOutputTokens = positiveInt(record.maxOutputTokens);
        if (contextLength !== undefined) next.contextLength = contextLength;
        if (maxOutputTokens !== undefined) next.maxOutputTokens = maxOutputTokens;
        if (Array.isArray(record.reasoningLevels)) {
          const levels = record.reasoningLevels
            .filter((v): v is string => typeof v === "string")
            .map((v) => v.trim())
            .filter(Boolean);
          if (levels.length > 0) next.reasoningLevels = levels;
        }
        entry = next;
      }
    }
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push(entry);
  }
  return out;
}
