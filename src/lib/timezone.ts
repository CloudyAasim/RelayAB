/**
 * src/lib/timezone.ts
 *
 * Fixed-offset display timezones, each represented by one city per UTC offset.
 * Offsets are fixed (no DST), matching the usage report's offset bucketing; the
 * representative cities cover every inhabited offset from UTC-11 to UTC+14.
 *
 * Every reader that turns a stored (possibly absent) preference into an offset
 * or a label must go through here, so the default lives in exactly one place.
 */
import type { Timezone } from "@/lib/db/types";

export interface TimezoneOption {
  value: Timezone;
  /** i18n key for the human label. */
  labelKey: string;
  /** Fixed UTC offset in minutes. */
  offsetMinutes: number;
  /** IANA name that renders this fixed offset for `Intl` formatting. */
  iana: string;
}

/**
 * One representative city per offset, ordered west to east. The default
 * (Shanghai) sits at its natural UTC+8 position and is selected initially.
 */
export const TIMEZONE_OPTIONS: readonly TimezoneOption[] = [
  { value: "pago-pago", labelKey: "timezone.pago-pago", offsetMinutes: -660, iana: "Pacific/Pago_Pago" },
  { value: "honolulu", labelKey: "timezone.honolulu", offsetMinutes: -600, iana: "Pacific/Honolulu" },
  { value: "anchorage", labelKey: "timezone.anchorage", offsetMinutes: -540, iana: "Etc/GMT+9" },
  { value: "san-francisco", labelKey: "timezone.san-francisco", offsetMinutes: -480, iana: "Etc/GMT+8" },
  { value: "denver", labelKey: "timezone.denver", offsetMinutes: -420, iana: "Etc/GMT+7" },
  { value: "mexico-city", labelKey: "timezone.mexico-city", offsetMinutes: -360, iana: "Etc/GMT+6" },
  { value: "new-york", labelKey: "timezone.new-york", offsetMinutes: -300, iana: "Etc/GMT+5" },
  { value: "santiago", labelKey: "timezone.santiago", offsetMinutes: -240, iana: "Etc/GMT+4" },
  { value: "sao-paulo", labelKey: "timezone.sao-paulo", offsetMinutes: -180, iana: "Etc/GMT+3" },
  { value: "praia", labelKey: "timezone.praia", offsetMinutes: -60, iana: "Atlantic/Cape_Verde" },
  { value: "utc", labelKey: "timezone.utc", offsetMinutes: 0, iana: "UTC" },
  { value: "paris", labelKey: "timezone.paris", offsetMinutes: 60, iana: "Etc/GMT-1" },
  { value: "cairo", labelKey: "timezone.cairo", offsetMinutes: 120, iana: "Etc/GMT-2" },
  { value: "istanbul", labelKey: "timezone.istanbul", offsetMinutes: 180, iana: "Europe/Istanbul" },
  { value: "tehran", labelKey: "timezone.tehran", offsetMinutes: 210, iana: "Asia/Tehran" },
  { value: "dubai", labelKey: "timezone.dubai", offsetMinutes: 240, iana: "Asia/Dubai" },
  { value: "kabul", labelKey: "timezone.kabul", offsetMinutes: 270, iana: "Asia/Kabul" },
  { value: "karachi", labelKey: "timezone.karachi", offsetMinutes: 300, iana: "Asia/Karachi" },
  { value: "new-delhi", labelKey: "timezone.new-delhi", offsetMinutes: 330, iana: "Asia/Kolkata" },
  { value: "kathmandu", labelKey: "timezone.kathmandu", offsetMinutes: 345, iana: "Asia/Kathmandu" },
  { value: "dhaka", labelKey: "timezone.dhaka", offsetMinutes: 360, iana: "Asia/Dhaka" },
  { value: "yangon", labelKey: "timezone.yangon", offsetMinutes: 390, iana: "Asia/Yangon" },
  { value: "jakarta", labelKey: "timezone.jakarta", offsetMinutes: 420, iana: "Asia/Jakarta" },
  { value: "shanghai", labelKey: "timezone.shanghai", offsetMinutes: 480, iana: "Asia/Shanghai" },
  { value: "tokyo", labelKey: "timezone.tokyo", offsetMinutes: 540, iana: "Asia/Tokyo" },
  { value: "adelaide", labelKey: "timezone.adelaide", offsetMinutes: 570, iana: "Australia/Darwin" },
  { value: "sydney", labelKey: "timezone.sydney", offsetMinutes: 600, iana: "Etc/GMT-10" },
  { value: "noumea", labelKey: "timezone.noumea", offsetMinutes: 660, iana: "Pacific/Noumea" },
  { value: "auckland", labelKey: "timezone.auckland", offsetMinutes: 720, iana: "Etc/GMT-12" },
  { value: "apia", labelKey: "timezone.apia", offsetMinutes: 780, iana: "Pacific/Apia" },
  { value: "kiritimati", labelKey: "timezone.kiritimati", offsetMinutes: 840, iana: "Pacific/Kiritimati" },
];

const BY_VALUE = new Map(TIMEZONE_OPTIONS.map((option) => [option.value, option]));
const DEFAULT_OPTION = BY_VALUE.get("shanghai")!;

function optionFor(timezone: Timezone | null | undefined): TimezoneOption {
  return (timezone && BY_VALUE.get(timezone)) || DEFAULT_OPTION;
}

/** Offset for a stored preference; missing/unknown falls back to Shanghai. */
export function timezoneOffsetMinutes(timezone: Timezone | null | undefined): number {
  return optionFor(timezone).offsetMinutes;
}

/** i18n label key for a stored preference; missing/unknown falls back to Shanghai. */
export function timezoneLabelKey(timezone: Timezone | null | undefined): string {
  return optionFor(timezone).labelKey;
}

/** IANA zone name for `Intl` date formatting; missing/unknown → Shanghai. */
export function timezoneToIana(timezone: Timezone | null | undefined): string {
  return optionFor(timezone).iana;
}
