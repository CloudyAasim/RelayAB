/**
 * src/lib/utils.ts
 *
 * Tiny shared utilities.
 */
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { unitsToCredits } from "./quota/credits";
// Type-only: erased at build time, so this file stays free of a runtime
// dependency on the dictionary module.
import type { Locale } from "./i18n/dict";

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
export function formatCredits(units: number, locale: Locale): string {
  // `|| 0` folds -0 (Math.round(-0.4)) into 0, which Intl would print as "-0".
  const credits = Math.round(unitsToCredits(units)) || 0;
  if (!Number.isFinite(credits)) return "0";
  return Math.abs(credits) < 1e5 ? groupDigits(credits) : compactNumber(credits, locale);
}

/** The same 积分 at full precision, for tooltips and `title` attributes. */
export function formatCreditsExact(units: number): string {
  const credits = Math.round(unitsToCredits(units)) || 0;
  if (!Number.isFinite(credits)) return "0";
  return groupDigits(credits);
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

/** Group digits the en-US way. */
function groupDigits(n: number): string {
  return new Intl.NumberFormat("en-US").format(n);
}

/**
 * Three significant digits, with the superfluous zeros trimmed.
 *
 * Hand-written rather than `Intl.NumberFormat(…, { notation: "compact" })`
 * because that notation's output is ICU data: the same call renders "4.6亿"
 * on one Node build and "462M" on another depending on which locale data was
 * compiled in. A number that changes its unit between environments is worse
 * than one that is slightly verbose.
 */
function threeSignificant(v: number): string {
  const fixed = v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
  // Only decimals get trimmed: "100" must not become "1".
  return fixed.includes(".")
    ? fixed.replace(/0+$/, "").replace(/\.$/, "")
    : fixed;
}

/**
 * The compact ladder, one per locale, largest unit first.
 *
 * Chinese counts in 万 (1e4), 亿 (1e8) and 万亿 (1e12); English in the
 * internationally read K (1e3), M (1e6), B (1e9) and T (1e12). A Chinese
 * "4.62亿" is not a unit an English reader parses — it is not a translation
 * issue but a different numeral system, so the ladder has to switch with the
 * interface language rather than be translated.
 *
 * Order matters. A value is promoted by rounding, not by a threshold test:
 * 99,999,999 divided by 1e8 is 0.99999999, which rounds to "1" and is
 * therefore printed as "1亿" — just as 999,999 divides into "1M" in English.
 */
const COMPACT_LADDERS: Record<Locale, readonly { div: number; suffix: string }[]> = {
  "zh-CN": [
    { div: 1e12, suffix: "万亿" },
    { div: 1e8, suffix: "亿" },
    { div: 1e4, suffix: "万" },
  ],
  en: [
    { div: 1e12, suffix: "T" },
    { div: 1e9, suffix: "B" },
    { div: 1e6, suffix: "M" },
    { div: 1e3, suffix: "K" },
  ],
};

/** The unit a value is printed in, or `null` when it should stay exact. */
function compactNumber(n: number, locale: Locale): string {
  const abs = Math.abs(n);
  for (const { div, suffix } of COMPACT_LADDERS[locale]) {
    const text = threeSignificant(abs / div);
    if (Number(text) >= 1) return `${n < 0 ? "-" : ""}${text}${suffix}`;
  }
  return groupDigits(n);
}

/**
 * Format a count for display.
 *
 * Below 100,000 the exact figure is short enough to read and the four or five
 * significant digits are worth keeping, so it is printed in full. Above that
 * a six-figure number in a table cell is a wall of digits that the eye cannot
 * compare against its neighbour, and the same figure in a stat card is what
 * gets clipped; from there the locale's own ladder takes over with three
 * significant digits — `462,065,977` reads `4.62亿` in Chinese and `462M` in
 * English.
 *
 * `locale` is required on purpose: a call site that forgets it fails
 * type-check instead of silently printing Chinese units in an English
 * interface.
 *
 * The exact value is never lost — `formatNumberExact` renders it for the
 * `title` attribute of anything that shows the compact form.
 */
export function formatNumber(n: number, locale: Locale): string {
  if (!Number.isFinite(n)) return "—";
  return Math.abs(n) < 1e5 ? groupDigits(n) : compactNumber(n, locale);
}

/** The same count at full precision, for tooltips and `title` attributes. */
export function formatNumberExact(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return groupDigits(n);
}

/**
 * The `title` for a figure, but only where the figure was actually shortened.
 *
 * `4.62亿` earns a tooltip with `462,065,977` behind it; `4,044` does not —
 * a tooltip that repeats the digits already on screen teaches nothing and
 * makes every cell look like it is hiding something.
 */
export function exactTitle(shown: string, full: string | undefined): string | undefined {
  return full === undefined || shown === full ? undefined : full;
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
