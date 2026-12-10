/**
 * tests/unit/credits.test.ts
 *
 * 积分 unit helpers + formatting. Amounts are stored as integers in
 * 0.001-积分 units.
 */
import { describe, it, expect } from "vitest";
import { CREDIT_SCALE, creditsToUnits, unitsToCredits } from "@/lib/quota/credits";
import {
  formatCredits,
  formatCreditsExact,
  formatNumber,
  formatNumberExact,
} from "@/lib/utils";

describe("积分 units", () => {
  it("stores 1000 units per 积分", () => {
    expect(CREDIT_SCALE).toBe(1000);
  });

  it("converts 积分 into storage units", () => {
    expect(creditsToUnits(1)).toBe(1000);
    expect(creditsToUnits(500)).toBe(500_000);
    expect(creditsToUnits(0.001)).toBe(1);
  });

  it("rounds fractional conversions to whole units", () => {
    expect(creditsToUnits(0.0000004)).toBe(0);
    expect(Number.isInteger(creditsToUnits(1.23456789))).toBe(true);
  });

  it("converts storage units back into 积分", () => {
    expect(unitsToCredits(1000)).toBe(1);
    expect(unitsToCredits(1)).toBeCloseTo(0.001, 10);
  });

  it("treats non-finite input as zero", () => {
    expect(creditsToUnits(Number.NaN)).toBe(0);
    expect(unitsToCredits(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("formatCredits", () => {
  it("formats whole amounts without decimals", () => {
    expect(formatCredits(500_000)).toBe("500");
    expect(formatCredits(1000)).toBe("1");
  });

  // 面板只展示整数积分：小数位属于计费细节，展示时四舍五入。
  it("rounds partial amounts to the nearest whole credit", () => {
    expect(formatCredits(1234)).toBe("1"); // 1.234
    expect(formatCredits(1600)).toBe("2"); // 1.6
    expect(formatCredits(1499)).toBe("1"); // 1.499
    expect(formatCredits(1)).toBe("0"); // 0.001
    expect(formatCredits(499)).toBe("0"); // 0.499
  });

  // .5 必须向上进位 —— toFixed 会按银行家舍入到偶数。
  it("rounds halves up, not to even", () => {
    expect(formatCredits(500)).toBe("1");
    expect(formatCredits(1500)).toBe("2");
    expect(formatCredits(2500)).toBe("3");
  });

  it("keeps thousand separators below 100,000", () => {
    expect(formatCredits(12_345_000)).toBe("12,345");
    expect(formatCredits(99_999_000)).toBe("99,999");
  });

  // 六位以上的数字在卡片里会被裁掉，在表格里也难以对比。
  it("switches to the 万/亿 ladder from 100,000", () => {
    expect(formatCredits(100_000_000)).toBe("10万");
    expect(formatCredits(123_456_000)).toBe("12.3万");
  });

  it("keeps the exact figure available for tooltips", () => {
    expect(formatCreditsExact(123_456_000)).toBe("123,456");
    expect(formatCreditsExact(500_000)).toBe("500");
  });

  // Math.round(-0.4) 是 -0，Intl 会把它印成 "-0"。
  it("never prints negative zero", () => {
    expect(formatCredits(-400)).toBe("0");
    expect(formatCredits(-1)).toBe("0");
  });

  it("formats zero", () => {
    expect(formatCredits(0)).toBe("0");
  });

  it("survives non-finite input", () => {
    expect(formatCredits(Number.NaN)).toBe("0");
    expect(formatCredits(Number.POSITIVE_INFINITY)).toBe("0");
  });
});

describe("formatNumber", () => {
  it("prints small counts exactly, with separators", () => {
    expect(formatNumber(0)).toBe("0");
    expect(formatNumber(1_234)).toBe("1,234");
    expect(formatNumber(99_999)).toBe("99,999");
  });

  // 462,065,977 在窄卡片里会显示成「462,065...」，而截断的数字毫无用处。
  it("compacts from 100,000 into 万/亿/万亿", () => {
    expect(formatNumber(100_000)).toBe("10万");
    expect(formatNumber(462_065_977)).toBe("4.62亿");
    expect(formatNumber(1_000_000_000_000)).toBe("1万亿");
  });

  // 99,999,999 / 1e8 = 0.99999999，四舍五入后应进位到「1亿」，
  // 而不是「9999.99万」。
  it("promotes a unit when rounding carries into it", () => {
    expect(formatNumber(99_999_999)).toBe("1亿");
    expect(formatNumber(99_999)).toBe("99,999");
  });

  it("keeps the figure short and trims trailing zeros", () => {
    expect(formatNumber(123_456)).toBe("12.3万");
    expect(formatNumber(1_234_567)).toBe("123万");
    expect(formatNumber(12_000_000)).toBe("1200万");
  });

  it("keeps the sign on negatives", () => {
    expect(formatNumber(-100_000)).toBe("-10万");
    expect(formatNumber(-462_065_977)).toBe("-4.62亿");
  });

  it("prints an em dash for non-finite input", () => {
    expect(formatNumber(Number.NaN)).toBe("—");
    expect(formatNumber(Number.POSITIVE_INFINITY)).toBe("—");
  });

  it("keeps the exact figure available for tooltips", () => {
    expect(formatNumberExact(462_065_977)).toBe("462,065,977");
    expect(formatNumberExact(99_999)).toBe("99,999");
    expect(formatNumberExact(Number.NaN)).toBe("—");
  });
});
