/**
 * src/lib/utils.ts
 *
 * Tiny shared utilities.
 */
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { unitsToCredits } from "./quota/credits";

/**
 * Standard `cn` helper: clsx + tailwind-merge so duplicate Tailwind
 * classes get resolved correctly (last one wins).
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * Format a 积分 amount stored in integer 0.001-积分 units.
 *
 * 积分 are shown rounded to the nearest whole number ("1.6" → "2", "0.4" →
 * "0") on every panel screen: the sub-credit precision of the ledger is a
 * billing detail, and a decimal point next to a thousands separator reads as
 * ambiguity at a glance. Round with `Math.round`, not `toFixed`: the latter
 * rounds .5 to even, so "2.5" would display as "2".
 *
 * Display only — storage, quotas and billing keep their 0.001 resolution.
 */
export function formatCredits(units: number): string {
  // `|| 0` folds -0 (Math.round(-0.4)) into 0, which Intl would print as "-0".
  const credits = Math.round(unitsToCredits(units)) || 0;
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(credits);
}

/**
 * Compare two pieces of text the same way on every machine.
 *
 * `localeCompare` with no locale follows the **ambient** locale, and the
 * ambient locale is not the same everywhere: on a machine with a Chinese
 * locale it sorts by pinyin, and on the CI runner — which has no UTF-8
 * locale set — it falls back to code point order. The same deployment
 * therefore showed its pages in two different orders depending on where it
 * ran, and the test that pinned the order only ever saw the one its own
 * machine produced.
 *
 * So: compare the lower-cased strings by code point. That is the same answer
 * on every platform and every Node build, it is case-insensitive for Latin
 * text (so "apple" sorts before "Banana", as a reader expects), and for
 * Chinese it is a stable order rather than a pinyin order that only some
 * machines agree on.
 */
export function compareText(a: string, b: string): number {
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  if (la < lb) return -1;
  if (la > lb) return 1;
  return 0;
}

/** Format a number with thousand separators. */
export function formatNumber(n: number): string {
  return new Intl.NumberFormat("en-US").format(n);
}

/**
 * Format an ISO timestamp as `YYYY-MM-DD, HH:mm` (24-hour, log-friendly and
 * unambiguous for a Chinese-first UI).
 *
 * Pass `timeZone` (an IANA name such as "UTC" or "Asia/Shanghai") to render the
 * timestamp in the user's chosen display timezone. Omitted, the runtime's own
 * zone is used.
 *
 * Built from `formatToParts` rather than a locale string, so the separator and
 * field order cannot drift with the runtime's locale data.
 */
export function formatDate(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";

  const parts = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    // 24-hour clock (h23 keeps midnight at 00:00 rather than 24:00).
    hourCycle: "h23",
    ...(timeZone ? { timeZone } : {}),
  }).formatToParts(d);

  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}, ${get("hour")}:${get("minute")}`;
}
