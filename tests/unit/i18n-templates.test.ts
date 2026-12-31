/**
 * tests/unit/i18n-templates.test.ts
 *
 * The two template catalogues are data, and the interfaces print their words
 * through a template-literal key:
 *
 *   tOr(t, `providerTemplates.${tpl.id}.label`, tpl.label)
 *
 * Which is exactly the shape `i18n-usage.test.ts` cannot see — it matches
 * literal dotted keys, and a key assembled at runtime is not one. So a template
 * added, renamed or dropped in either module can lose its translation without a
 * single test going red.
 *
 * And `tOr` makes that failure quiet rather than loud: when the key is missing
 * it prints the module's own fallback, which is Chinese. An English deployment
 * then shows Chinese prose in a dropdown and nothing throws, nothing logs, and
 * the build is green. These tests exist so that is a red test instead.
 *
 * The one trap here is that several names are proper nouns — `OpenAI`,
 * `SearXNG`, `Tavily` — and read the same in both locales. Equality between
 * zh and en is therefore *not* evidence of a missing translation, and this file
 * must never assert `zh !== en` on a label. What it asserts instead is
 * membership in each dictionary directly, which the en fallback inside
 * `translate()` cannot disguise.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DICTS, SUPPORTED_LOCALES, translate, tOr } from "@/lib/i18n/dict";
import { PROVIDER_TEMPLATES } from "@/lib/providers/templates";
import { SEARCH_TEMPLATES } from "@/lib/search/templates";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf-8");

const CJK = /[一-鿿]/;

/**
 * One catalogue entry, flattened to the two fields that have a dictionary key.
 *
 * `providerTemplates` calls the display string `label`; `searchTemplates`
 * calls it `name`. Both build `${prefix}.${id}.label|name` at the call site, so
 * the shape is recorded here once rather than in every assertion.
 */
interface TemplateCase {
  prefix: "providerTemplates" | "searchTemplates";
  id: string;
  /** The module's own fallback, which `tOr` prints when the key is missing. */
  label: string;
  description: string;
  /** The suffix the interface appends — `label` for providers, `name` for search. */
  labelKey: "label" | "name";
}

const CASES: TemplateCase[] = [
  ...PROVIDER_TEMPLATES.map((tpl) => ({
    prefix: "providerTemplates" as const,
    id: tpl.id,
    label: tpl.label,
    description: tpl.description,
    labelKey: "label" as const,
  })),
  ...SEARCH_TEMPLATES.map((tpl) => ({
    prefix: "searchTemplates" as const,
    id: tpl.id,
    label: tpl.name,
    description: tpl.description,
    labelKey: "name" as const,
  })),
];

/** The dictionary key the interface builds, without guessing its shape. */
const keyOf = (c: TemplateCase, field: "label" | "description") =>
  `${c.prefix}.${c.id}.${field === "label" ? c.labelKey : "description"}`;

describe("every template is translated in every locale", () => {
  it("reads the real catalogues, not a copy of them", () => {
    // Without this, a module that stopped exporting entries would make every
    // loop below iterate nothing and pass.
    expect(CASES).toHaveLength(PROVIDER_TEMPLATES.length + SEARCH_TEMPLATES.length);
    expect(CASES.length).toBeGreaterThanOrEqual(14);

    const ids = CASES.map((c) => `${c.prefix}.${c.id}`);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("has both keys for every entry, in both dictionaries", () => {
    // Membership is checked against `DICTS[locale]` rather than through
    // `translate()`: that function falls back to English, so a zh-locale
    // lookup would happily answer with an English string and prove nothing
    // about the zh block.
    const missing: string[] = [];
    for (const locale of SUPPORTED_LOCALES) {
      for (const c of CASES) {
        for (const field of ["label", "description"] as const) {
          const key = keyOf(c, field);
          if (!(key in DICTS[locale])) missing.push(`${locale}: ${key}`);
        }
      }
    }

    expect(missing, `missing dictionary keys:\n${missing.join("\n")}`).toEqual([]);
  });

  it("resolves each key to words rather than echoing the key back", () => {
    // The same failure the guard test catches for literal keys: a typo in the
    // dict block leaves the dotted key on screen, and `tOr` never even gets a
    // chance to fall back because the key itself is what comes out.
    const echoed: string[] = [];
    for (const locale of SUPPORTED_LOCALES) {
      for (const c of CASES) {
        for (const field of ["label", "description"] as const) {
          const key = keyOf(c, field);
          if (translate(locale, key) === key) echoed.push(`${locale}: ${key}`);
        }
      }
    }

    expect(echoed, `keys resolving to themselves:\n${echoed.join("\n")}`).toEqual([]);
  });

  it("writes the zh descriptions in Chinese and the en ones not", () => {
    // What this catches: the `en` block present but copied from zh, or the zh
    // block deleted while the en one remains. Labels are excluded because a
    // proper noun is legitimately `DeepSeek` in both.
    const wrong: string[] = [];
    for (const c of CASES) {
      if (!CJK.test(translate("zh-CN", keyOf(c, "description")))) {
        wrong.push(`zh-CN: ${c.prefix}.${c.id}.description`);
      }
      if (CJK.test(translate("en", keyOf(c, "description")))) {
        wrong.push(`en: ${c.prefix}.${c.id}.description`);
      }
    }

    expect(wrong, `descriptions in the wrong language:\n${wrong.join("\n")}`).toEqual([]);
  });

  it("keeps a proper-noun label in both dictionaries, though the words match", () => {
    // The reason no test above compares zh with en: these are the labels whose
    // two translations are the same string, and they are *not* untranslated.
    // Pinning them is what stops a future reader "fixing" the file with a
    // zh !== en assertion that would fail on correct data.
    const sameLabels = CASES.filter(
      (c) => translate("zh-CN", keyOf(c, "label")) === translate("en", keyOf(c, "label")),
    );
    expect(sameLabels.length).toBeGreaterThan(0);
    for (const c of sameLabels) {
      const key = keyOf(c, "label");
      expect(key in DICTS["zh-CN"]).toBe(true);
      expect(key in DICTS.en).toBe(true);
    }
  });

  it("has a translation for every entry the module itself carries", () => {
    // The fallback is the module's own string, so dropping an entry from the
    // dictionary silently shows Chinese on the English side. In English the
    // value must not be the Chinese fallback; the eq check above proves the
    // key exists, this one proves it was actually written.
    const untranslated = CASES.filter(
      (c) => translate("en", keyOf(c, "label")) === c.label,
    ).filter((c) => CJK.test(c.label));
    expect(untranslated).toEqual([]);
  });
});

describe("tOr falls back only when the dictionary has nothing", () => {
  const t = (locale: "zh-CN" | "en") => (key: string) => translate(locale, key);

  it("prints the dictionary's words when the key resolves", () => {
    const c = CASES[0];
    const key = keyOf(c, "label");
    expect(tOr(t("en"), key, "FALLBACK")).toBe(translate("en", key));
    expect(tOr(t("en"), key, "FALLBACK")).not.toBe("FALLBACK");
  });

  it("prints the module's own words when it does not", () => {
    // This is the contract the forms rely on, and it is also the reason a
    // missing key is invisible at runtime — so it is asserted here rather than
    // trusted.
    expect(tOr(t("en"), "providerTemplates.does-not-exist.label", "Custom (OpenAI-compatible)")).toBe(
      "Custom (OpenAI-compatible)",
    );
  });
});

describe("the forms build the keys this file checks", () => {
  // A dictionary full of `providerTemplates.*` keys proves nothing if the form
  // builds `providerTemplate.*` or reaches for `tpl.label` directly. These grep
  // the two call sites, so the shape asserted above and the shape in use are
  // the same one.
  const PROVIDERS = read("src", "app", "(admin)", "admin", "providers", "CreateProviderButton.tsx");
  const SEARCH = read("src", "features", "admin", "providers", "search", "SearchProviderForm.tsx");

  it("the provider form asks for both the label and the description", () => {
    expect(PROVIDERS).toMatch(/tOr\(t, `providerTemplates\.\$\{[^}]+\}\.label`/);
    expect(PROVIDERS).toMatch(/tOr\(t, `providerTemplates\.\$\{[^}]+\}\.description`/);
  });

  it("the search form asks for the name and the description", () => {
    expect(SEARCH).toMatch(/tOr\(t, `searchTemplates\.\$\{[^}]+\}\.name`/);
    expect(SEARCH).toMatch(/tOr\(t, `searchTemplates\.\$\{[^}]+\}\.description`/);
  });
});
