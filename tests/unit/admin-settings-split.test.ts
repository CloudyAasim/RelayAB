/**
 * tests/unit/admin-settings-split.test.ts
 *
 * Three forms, three buttons, one settings table.
 *
 * They were one component with one button over the custom pages, the site copy
 * and the per-model notes. Two consequences, and the second is the one that
 * loses data:
 *
 *  - saving anything saved everything, so the button under the field you were
 *    looking at did not obviously govern the fields above it;
 *  - worse, each save rewrote *all three* from whatever the form was holding,
 *    including fields a half-finished edit had left blank.
 *
 * The endpoint only writes the keys present in the body, so the fix is entirely
 * in what each form sends. That is what these tests pin — the payload builders
 * are exported for exactly this reason.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { docsPagesPayload } from "@/app/(admin)/admin/settings/DocsPagesForm";
import { docsSitePayload } from "@/app/(admin)/admin/settings/DocsSiteForm";
import {
  modelConfigPayload,
  rowProblem,
  rowSummary,
  type ModelConfigRow,
} from "@/lib/admin/model-config";
import { translate, type Locale } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf-8");

/**
 * The two exported string builders take the translator rather than reaching for
 * one, so they can be read in a given locale without a React tree. These are
 * the real translations, not stubs: a test that fed them a fake `t` would pin
 * the shape of the call and not whether the words exist.
 */
const tIn = (locale: Locale) => (key: string, vars?: Record<string, string | number>) =>
  translate(locale, key, vars);
const zh = tIn("zh-CN");
const en = tIn("en");

const PAGES = read("src", "app", "(admin)", "admin", "settings", "DocsPagesForm.tsx");
const SITE = read("src", "app", "(admin)", "admin", "settings", "DocsSiteForm.tsx");
const CONFIG = read("src", "app", "(admin)", "admin", "model-notes", "ModelConfigForm.tsx");
const SETTINGS_PAGE = read("src", "app", "(admin)", "admin", "settings", "page.tsx");
const NOTES_PAGE = read("src", "app", "(admin)", "admin", "model-notes", "page.tsx");
const NAV = read("src", "lib", "navigation.ts");

/** One gateway-editable row, as the editor would hold it. */
const row = (over: Partial<ModelConfigRow> = {}): ModelConfigRow => ({
  store: "provider",
  providerId: "p1",
  providerName: "MiniMax",
  clientId: "M3",
  kind: "chat",
  capability: null,
  endpoint: null,
  gatewayEditable: true,
  upstreamId: "M3",
  displayName: "M3",
  // What this model is for. A conversation model, like every row that
  // predates the field.
  purpose: "chat",
  contextLength: 200000,
  maxOutputTokens: 8192,
  // What the vendor published, or what the operator declared beside the window.
  reasoningLevels: ["low", "medium", "high"],
  // The row below is a model that takes levels, so the default here is the one
  // that leaves the assistant's control live. A test row that silently carried
  // `false` would pass a rendering assertion about a disabled control it never
  // asked for.
  reasoningEffortSupported: true,
  // A row that predates the field has not declared anything, which is not the
  // same as having declared that the model cannot be switched off.
  thinkingSwitchSupported: true,
  inputCost: 1,
  outputCost: 2,
  enabled: true,
  pricePerItem: null,
  note: "",
  tags: "",
  hidden: false,
  ...over,
});

describe("each form sends only its own fields", () => {
  it("the pages form sends docPages and nothing else", () => {
    expect(Object.keys(docsPagesPayload([{ id: "a", title: "A", body: "x" }]))).toEqual(["docPages"]);
  });

  it("the site form sends the site fields and nothing else", () => {
    const keys = Object.keys(
      docsSitePayload({
        siteName: "n",
        siteDescription: "d",
        supportContact: "c",
        publicCatalog: true,
      }),
    );
    expect(keys.sort()).toEqual(
      ["publicCatalog", "siteDescription", "siteName", "supportContact"].sort(),
    );
  });

  it("the model form sends its own two, and no settings keys at all", () => {
    // It writes to a different resource — the provider record — so it must not
    // travel through the settings endpoint with the other two.
    expect(Object.keys(modelConfigPayload([row()])).sort()).toEqual(["models", "notes"]);
  });

  it("so saving one cannot rewrite the other two", () => {
    // The behaviour under test, stated directly: each payload must not mention
    // the other forms' keys. The endpoint writes only what it is given, so a
    // form that sends `modelNotes` while saving the site name is the bug.
    const pages = JSON.stringify(docsPagesPayload([{ id: "a", title: "A", body: "x" }]));
    const site = JSON.stringify(docsSitePayload({ siteName: "n" }));
    const model = JSON.stringify(modelConfigPayload([row()]));

    expect(pages).not.toMatch(/modelNotes|siteName|publicCatalog|supportContact/);
    expect(site).not.toMatch(/modelNotes|docPages/);
    expect(model).not.toMatch(/docPages|siteName|publicCatalog|supportContact/);
  });

  it("and none of them writes an announcement", () => {
    // The announcement textarea this form used to hold is gone: a notice has a
    // lifetime, so it is a row with a schedule, not a value on the settings
    // card. Two settings keys that both claimed to be "the announcement" is
    // exactly the drift that retirement removed. The prose above the form may
    // still say where it went, so this reads the field, not the comments.
    expect(
      JSON.stringify(
        docsSitePayload({ siteName: "n", siteDescription: "d", supportContact: "c" }),
      ),
    ).not.toMatch(/announcement/i);
    expect(SITE).not.toMatch(/docs-announcement|setAnnouncement/);
    expect(SETTINGS_PAGE).not.toMatch(/announcement/i);
    const route = read("src", "app", "api", "admin", "settings", "route.ts");
    expect(route).not.toMatch(/announcement:\s*z\./);
  });

  it("the model form has its own endpoint, because its data lives elsewhere", () => {
    // A context window is a provider field. Sending it to /api/admin/settings
    // would be a lie about where it lands, and it would land nowhere.
    expect(CONFIG).toContain("adminApi.modelConfig.update(");
    expect(CONFIG).not.toMatch(/"\/api\/admin\/settings"/);
    const CLIENT = read("src", "features", "admin", "api.ts");
    expect(CLIENT).toContain('"/api/admin/model-config"');
  });
});

describe("each section has its own save", () => {
  it("two buttons on this page, not one", () => {
    const buttons = [CONFIG, PAGES].filter((f) => f.includes("admin.docsSettings.save"));
    expect(buttons).toHaveLength(2);
  });

  it("and the combined form is gone", () => {
    // It cannot merely be unused: a component that still writes all three keys
    // from one form is the defect, whatever imports it.
    expect(() => read("src", "app", "(admin)", "admin", "settings", "DocsSettingsForm.tsx")).toThrow();
  });

  it("the site form has its own, over on the settings page", () => {
    expect(SITE).toMatch(/useSettingsSave/);
    const helper = read("src", "components", "admin", "useSettingsSave.ts");
    expect(helper).toMatch(/router\.refresh\(\)/);
    expect(helper).toMatch(/setMessage/);
  });
});

describe("the model notes are their own page, and carry the configuration too", () => {
  it("a route, at the same level as the system settings", () => {
    expect(NOTES_PAGE).toMatch(/export default async function ModelNotesPage/);
    expect(NAV).toMatch(/href: "\/admin\/model-notes"/);
    // A sibling, not a child: it is not reachable only through the settings page.
    expect(NAV).not.toMatch(/href: "\/admin\/settings\/model-notes"/);
  });

  it("listed in the admin group before the settings, not buried under it", () => {
    const at = NAV.indexOf('href: "/admin/model-notes"');
    const settings = NAV.indexOf('href: "/admin/settings"');
    expect(at).toBeGreaterThan(-1);
    expect(settings).toBeGreaterThan(-1);
    expect(at).toBeLessThan(settings);
  });

  it("and the model list is gone from the system settings", () => {
    expect(SETTINGS_PAGE).not.toMatch(/ModelConfigForm/);
    expect(SETTINGS_PAGE).not.toMatch(/modelNotes/);
  });

  it("and so is the custom documentation, which was rendered on both pages", () => {
    // Both lists describe everything the deployment serves, so the editor lived
    // twice: two copies of the same rows, each with its own unsaved state. It
    // lives here only, beside the models it is written about.
    expect(SETTINGS_PAGE).not.toMatch(/DocsPagesForm/);
    expect(SETTINGS_PAGE).not.toMatch(/docPages/);
  });

  it("it still gets its rows from the live providers, not from a copy", () => {
    expect(NOTES_PAGE).toMatch(/listProviders/);
    expect(NOTES_PAGE).toMatch(/listMediaProviders/);
  });

  it("and it holds the custom documentation too", () => {
    expect(NOTES_PAGE).toMatch(/<DocsPagesForm/);
  });
});

describe("the rows are collapsed until asked for", () => {
  /**
   * Fifteen models of eleven fields is two hundred controls on one screen, and
   * the question an operator usually has is "what does this one model do". A
   * row that opens by default answers neither.
   */
  it("no row starts expanded", () => {
    expect(CONFIG).toMatch(/useState<Set<string>>\(new Set\(\)\)/);
    expect(CONFIG).not.toMatch(/new Set\(list\.map/);
  });

  it("and the whole section can be folded away too", () => {
    // Through the shared card now — the hand-rolled state is gone — but still
    // open by default, because this form is the page's content.
    expect(CONFIG).toMatch(/defaultOpen = true/);
    expect(CONFIG).toMatch(/<CollapsibleCard[\s\S]*?defaultOpen=\{defaultOpen\}/);
  });

  it("a collapsed row still says enough to recognise it", () => {
    // The provider, the window, whether it is off — otherwise finding the right
    // row means expanding all of them.
    expect(CONFIG).toMatch(/rowSummary\(t, row\)/);
  });

  it("and the summary is built from the row's real state", () => {
    const off = rowSummary(zh, { ...row(), enabled: false });
    expect(off).toMatch(/停用/);
    const hidden = rowSummary(zh, { ...row(), hidden: true });
    expect(hidden).toMatch(/文档已隐藏/);
    const noted = rowSummary(zh, { ...row(), note: "一句话" });
    expect(noted).toMatch(/已写说明/);
    // A media model has no token window, so the summary must not claim one.
    const media = rowSummary(zh, { ...row({ store: "media", kind: "media", gatewayEditable: false }), capability: "image.generate" });
    expect(media).toContain("image.generate");
    expect(media).not.toMatch(/200k/);
  });

  it("and it speaks the locale it was handed", () => {
    const english = rowSummary(en, { ...row(), enabled: false, hidden: true, note: "x" });
    expect(english).toContain("gateway off");
    expect(english).toContain("hidden from docs");
    expect(english).toContain("noted");
    // The chips are the dictionary's words in both locales; a key that fell
    // through would show up here as its own dotted name.
    expect(english).not.toMatch(/admin\.modelConfig\./);
    expect(rowSummary(en, row())).not.toMatch(/admin\.modelConfig\./);
  });

  it("a price per item is a price, not a bare number", () => {
    const media = row({ store: "media", kind: "media", gatewayEditable: false, pricePerItem: 12 });
    expect(rowSummary(zh, media)).toContain("12 积分/件");
    expect(rowSummary(en, media)).toContain("12 credits/item");
  });
});

describe("a row that cannot be saved says which field and why", () => {
  it("names the input the form prints, not an internal property", () => {
    // The label comes from the same key the field above the box uses, so the
    // message and the label cannot drift apart.
    expect(rowProblem(zh, { ...row(), contextLength: 0 })).toContain(translate("zh-CN", "admin.providers.contextLabel"));
    expect(rowProblem(en, { ...row(), contextLength: 0 })).toContain(translate("en", "admin.providers.contextLabel"));
    expect(rowProblem(zh, { ...row(), inputCost: -1 })).toContain(
      translate("zh-CN", "admin.providers.create.inputCost"),
    );
  });

  it("reads as a sentence in both locales", () => {
    expect(rowProblem(zh, { ...row(), maxOutputTokens: 0 })).toMatch(/必须是正整数$/);
    expect(rowProblem(en, { ...row(), maxOutputTokens: 0 })).toContain("must be a positive whole number");
    expect(rowProblem(en, { ...row(), outputCost: -3 })).toContain("cannot be negative");
    expect(rowProblem(zh, { ...row(), clientId: "  " })).toBe(translate("zh-CN", "admin.modelConfig.problem.clientIdEmpty"));
    expect(rowProblem(en, { ...row(), clientId: "  " })).toBe(translate("en", "admin.modelConfig.problem.clientIdEmpty"));
  });

  it("lets a valid row through, and does not invent a limit for a media model", () => {
    expect(rowProblem(zh, row())).toBeNull();
    // A media row's numbers are its spec's, so the token checks do not apply.
    expect(rowProblem(zh, { ...row({ store: "media", kind: "media", gatewayEditable: false }), contextLength: 0 })).toBeNull();
  });
});

describe("what a row is allowed to offer", () => {
  it("a chat model carries the whole OpenAI-compatible configuration", () => {
    const out = modelConfigPayload([row()]);
    expect(out.models).toHaveLength(1);
    // The two cache prices are in the list, and they are *always* present: this
    // route merges, so an absent field reads as "keep the stored price" and a
    // cleared box would be unable to clear anything. Blank travels as `null`.
    expect(Object.keys(out.models[0]).sort()).toEqual(
      [
        "cachedInputCost",
        "cacheWriteCost",
        "clientId",
        "contextLength",
        "displayName",
        "enabled",
        "inputCost",
        "maxOutputTokens",
        "outputCost",
        "providerId",
        "purpose",
        "upstreamId",
      ].sort(),
    );
    expect(out.models[0].cachedInputCost).toBeNull();
    expect(out.models[0].cacheWriteCost).toBeNull();
    // The purpose always travels too: this route merges, so an absent field
    // reads as "keep the stored purpose" — and a vector model that silently
    // reverted to being a conversation model would be filed in the wrong group
    // of the account's model list.
    expect(out.models[0].purpose).toBe("chat");
  });

  it("a zero cache price is a price, not an absence", () => {
    // "This cache is free" and "this cache was never priced" are different
    // answers, and only the first is a decision. Collapsing them would make a
    // free cache unpriceable.
    const out = modelConfigPayload([row({ cachedInputCost: 0, cacheWriteCost: 12 })]);
    expect(out.models[0].cachedInputCost).toBe(0);
    expect(out.models[0].cacheWriteCost).toBe(12);
  });

  it("a media model does not, because a spec drives it", () => {
    // A context window and a token price on a media model would be fields that
    // save and do nothing.
    const out = modelConfigPayload([
      row({ store: "media", kind: "media", gatewayEditable: false, capability: "image.generate" }),
    ]);
    expect(out.models).toHaveLength(0);
    // Its documentation note still saves.
    expect(out.notes).toBeTypeOf("object");
  });

  it("a cleared field becomes unset, not a stored blank", () => {
    expect(modelConfigPayload([row({ note: "  ", tags: " , " })]).notes).toEqual({});
  });

  it("a model with nothing on it is simply absent from the notes", () => {
    expect(modelConfigPayload([row()]).notes).toEqual({});
  });

  it("the note keeps its tags as a list, not a string", () => {
    const out = modelConfigPayload([row({ tags: "chat, vision , fast" })]);
    expect(out.notes.M3?.tags).toEqual(["chat", "vision", "fast"]);
  });
});
