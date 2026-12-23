/**
 * Numeric text parsing for configuration inputs.
 *
 * Operators write token limits the way vendor documentation does — `1M`,
 * `128k`, `256K` — while storage keeps raw integers. Accepting only bare
 * digits turned a correctly configured model into a validation error for
 * anyone who copied the shorthand from the vendor's page.
 *
 * The parser is deliberately explicit about what it accepts: a single decimal
 * number followed by an optional unit. Anything else returns `null` so callers
 * keep the previous value instead of silently storing `NaN` or a truncated
 * prefix.
 */

const SUFFIX: Record<string, number> = {
  k: 1e3,
  m: 1e6,
  b: 1e9,
  g: 1e9,
  t: 1e12,
  "万": 1e4,
  "亿": 1e8,
  "万亿": 1e12,
};

/**
 * Parse `1M`, `128k`, `1.5M`, `1,048,576`, `256 万` and plain decimals.
 *
 * Thousands separators and spaces inside the number are ignored so pasted
 * values from spreadsheets and docs parse as well. Returns `null` for blank
 * input, malformed text, or values that overflow to infinity.
 */
export function parseNumberShorthand(raw: string): number | null {
  const cleaned = raw.trim().replace(/[,_\s]/g, "");
  if (!cleaned) return null;
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(万亿|[kmbtg]|万|亿)?$/i.exec(cleaned);
  if (!match) return null;
  const base = Number(match[1]);
  const suffix = match[2]?.toLowerCase();
  const multiplier = suffix ? SUFFIX[suffix] : 1;
  if (!Number.isFinite(base) || multiplier === undefined) return null;
  const value = base * multiplier;
  if (!Number.isFinite(value)) return null;
  // `1.1k` multiplies to 1100.0000000000002 in binary floating point; trim
  // the noise without touching any meaningful decimal place.
  const normalized = Number(value.toPrecision(15));
  return normalized === 0 ? 0 : normalized;
}

/**
 * Parse an integer-only shorthand such as token counts.
 *
 * A fractional result is refused so `1.5` in a token box does not silently
 * round to 2, while `1.5k` is exactly 1500 and accepted.
 */
export function parseIntegerShorthand(raw: string): number | null {
  const value = parseNumberShorthand(raw);
  if (value === null || !Number.isInteger(value)) return null;
  return value;
}
