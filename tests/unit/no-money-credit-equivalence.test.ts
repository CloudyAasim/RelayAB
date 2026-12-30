/**
 * tests/unit/no-money-credit-equivalence.test.ts
 *
 * Credits are RelayAB's own internal quota unit, configured by the operator;
 * they are not money and have no fixed exchange rate to any currency. This
 * guard keeps the old "1 元 = 100 积分" / "¥ × 100" rules (and any fixed
 * currency-to-credit conversion) out of the code, prompts and docs.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const EXTENSIONS = new Set([".ts", ".tsx", ".md", ".mjs", ".cjs", ".json"]);

function walk(dir: string, out: string[]): void {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (EXTENSIONS.has(full.slice(full.lastIndexOf(".")))) out.push(full);
  }
}

const files: string[] = [];
walk(join(ROOT, "src"), files);
walk(join(ROOT, "docs"), files);
walk(join(ROOT, "scripts"), files);
for (const top of ["README.md", "AGENTS.md"]) {
  try {
    files.push(join(ROOT, top));
  } catch {
    /* absent is fine */
  }
}

const FORBIDDEN: Array<{ name: string; re: RegExp }> = [
  { name: "1 元 = 100 积分", re: /1\s*元\s*=\s*100\s*积分/ },
  { name: "1 CNY = 100 credits", re: /1\s*CNY\s*=\s*100\s*credits/i },
  { name: "人民币价 × 100", re: /人民币价\s*[×x*]\s*100/ },
  { name: "CNY price × 100", re: /CNY price\s*[×x*]\s*100/i },
  { name: "creditConversion field", re: /creditConversion/ },
  { name: "美元价按…折算", re: /美元价按.{0,20}(?:折算|换算)/ },
  { name: "0.2 元/百万 token", re: /0\.2\s*元/ },
  { name: "yuan rather than credits", re: /yuan\s+rather\s+than\s+credits/i },
  { name: "credits and yuan mixed", re: /credits\s+and\s+yuan/i },
];

describe("credits are never equated with money", () => {
  it("no fixed currency-to-credit conversion rule remains in source, docs or scripts", () => {
    const hits: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf-8");
      for (const { name, re } of FORBIDDEN) {
        if (re.test(text)) hits.push(`${relative(ROOT, file).replace(/\\/g, "/")}: ${name}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("the assistant prompt states credits are not currency and forbids conversion", () => {
    const prompts = readFileSync(join(ROOT, "src", "lib", "assistant", "prompts.ts"), "utf-8");
    const promptsEn = readFileSync(join(ROOT, "src", "lib", "assistant", "prompts.en.ts"), "utf-8");
    expect(prompts).toContain("不要把货币金额和积分画等号");
    expect(prompts).toContain("不是货币");
    expect(promptsEn).toContain("Never equate a currency amount with credits");
    expect(promptsEn).toContain("not currency");
  });
});
