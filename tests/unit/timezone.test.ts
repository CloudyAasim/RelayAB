import { describe, it, expect } from "vitest";
import {
  TIMEZONE_OPTIONS,
  timezoneLabelKey,
  timezoneOffsetMinutes,
  timezoneToIana,
} from "@/lib/timezone";
import { formatDate } from "@/lib/utils";

describe("timezone helpers", () => {
  it("maps stored values to offsets, defaulting to Shanghai (UTC+8)", () => {
    expect(timezoneOffsetMinutes("utc")).toBe(0);
    expect(timezoneOffsetMinutes("shanghai")).toBe(480);
    expect(timezoneOffsetMinutes(undefined)).toBe(480);
    expect(timezoneOffsetMinutes(null)).toBe(480);
  });

  it("maps stored values to label keys, defaulting to Shanghai", () => {
    expect(timezoneLabelKey("utc")).toBe("timezone.utc");
    expect(timezoneLabelKey("shanghai")).toBe("timezone.shanghai");
    expect(timezoneLabelKey(undefined)).toBe("timezone.shanghai");
  });

  it("offers one city per UTC offset, including the designated representatives", () => {
    // Every option has its own offset: two cities for the same zone would make
    // the picker ask a question that changes nothing.
    expect(new Set(TIMEZONE_OPTIONS.map((option) => option.offsetMinutes)).size).toBe(
      TIMEZONE_OPTIONS.length,
    );
    expect(new Set(TIMEZONE_OPTIONS.map((option) => option.labelKey)).size).toBe(
      TIMEZONE_OPTIONS.length,
    );
    const values = TIMEZONE_OPTIONS.map((option) => option.value);
    for (const city of [
      "shanghai",
      "tokyo",
      "new-york",
      "san-francisco",
      "sydney",
      "utc",
    ]) {
      expect(values).toContain(city);
    }
    // The list runs west to east.
    const offsets = TIMEZONE_OPTIONS.map((option) => option.offsetMinutes);
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
  });

  it("maps to IANA names for Intl formatting, defaulting to Shanghai", () => {
    expect(timezoneToIana("utc")).toBe("UTC");
    expect(timezoneToIana("shanghai")).toBe("Asia/Shanghai");
    expect(timezoneToIana("tokyo")).toBe("Asia/Tokyo");
    expect(timezoneToIana("new-york")).toBe("Etc/GMT+5");
    expect(timezoneToIana(undefined)).toBe("Asia/Shanghai");
  });
});

describe("formatDate with a timezone", () => {
  const iso = "2026-09-27T16:30:00.000Z"; // 00:30 next day in Shanghai

  it("renders ISO-style YYYY-MM-DD, HH:mm in the requested zone", () => {
    expect(formatDate(iso, "UTC")).toBe("2026-09-27, 16:30");
    expect(formatDate(iso, "Asia/Shanghai")).toBe("2026-09-28, 00:30");
    // No AM/PM suffix anywhere.
    expect(formatDate(iso, "UTC")).not.toMatch(/\b(AM|PM)\b/);
  });

  it("still handles missing values", () => {
    expect(formatDate(null, "UTC")).toBe("—");
    expect(formatDate(undefined, "Asia/Shanghai")).toBe("—");
    expect(formatDate("not-a-date", "UTC")).toBe("—");
  });
});

describe("timezone preference dropdown", () => {
  it("renders a single select listing every representative city", () => {
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    const { join } = require("node:path") as typeof import("node:path");
    const form = readFileSync(
      join(process.cwd(), "src", "app", "(user)", "dashboard", "settings", "TimezoneForm.tsx"),
      "utf-8",
    );
    expect(form).toContain("<Select");
    expect(form).toContain("TIMEZONE_OPTIONS.map");
    expect(form).not.toContain('type="radio"');
  });
});
