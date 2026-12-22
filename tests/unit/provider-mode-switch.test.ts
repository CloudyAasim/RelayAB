/**
 * tests/unit/provider-mode-switch.test.ts
 *
 * The provider editor: two mutually exclusive modes, and a list of protocols
 * underneath the advanced one.
 *
 * Three things have to hold, and each has a way of quietly failing:
 *
 *  - the modes are **exclusive and legible**. The complaint was that you could
 *    not tell which one you were in; a two-segment pill with a background tint
 *    is not a thing anybody reads.
 *  - the advanced half is a **list**. A provider that serves Chat Completions
 *    and Anthropic Messages has two parameter vocabularies, and one document
 *    could only ever describe one of them.
 *  - the modes configure **different fields of the same row**, so neither save
 *    can clear the other.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SURFACES,
  readTextSpecs,
  specForSurface,
  validateTextSpecs,
} from "@/lib/protocol/text-specs";
import { protocolPreset } from "@/lib/protocol/text-protocols";
import { DICTS } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf-8");

const EDIT = read("src", "app", "(admin)", "admin", "providers", "ProviderActions.tsx");
const CREATE = read("src", "app", "(admin)", "admin", "providers", "CreateProviderButton.tsx");
const PAGE = read("src", "app", "(admin)", "admin", "providers", "page.tsx");
const ROUTES = read("src", "app", "(admin)", "admin", "providers", "ProviderSurfaceRoutes.tsx");
const MODE = read("src", "app", "(admin)", "admin", "providers", "ProviderModeSwitch.tsx");
/**
 * The two modals stopped spelling the form out in the refactor: they render
 * this, and it renders the switch, the interface selector and the protocol
 * list. Assertions about "the form" point here now — which is also the stronger
 * claim, because a modal can no longer differ without failing.
 */
const FORM = read("src", "app", "(admin)", "admin", "providers", "form", "ProviderForm.tsx");
const HOOK = read("src", "app", "(admin)", "admin", "providers", "form", "use-provider-form.ts");
const PAYLOAD = read("src", "lib", "admin", "provider-payload.ts");
const API_PATCH = read("src", "app", "api", "admin", "providers", "[id]", "route.ts");
const API_POST = read("src", "app", "api", "admin", "providers", "route.ts");
const DB = read("src", "lib", "db", "providers.ts");
const SQLITE = read("src", "lib", "db", "sqlite.ts");
const OPENAI = [
  read("src", "lib", "proxy", "dialects", "chat.ts"),
  read("src", "lib", "proxy", "dialects", "responses.ts"),
].join("\n");
const ANTHROPIC = read("src", "lib", "proxy", "anthropic.ts");

const spec = (protocol: string) => JSON.stringify(protocolPreset(protocol as never));

describe("which interfaces are on is the simple mode's business", () => {
  it("each surface decides for itself, so one provider can serve several", () => {
    // This predates the modes and is the actual answer to "can one provider
    // take OpenAI-compatible and Anthropic calls": one row, one key and one
    // model table shared between them.
    //
    // It used to be two checkboxes, and the two could not disagree about the
    // dialect: one "OpenAI side" spoke one dialect for three surfaces. So a
    // vendor publishing both `/v1/chat/completions` and `/v1/responses` could
    // not serve one natively and the other by translation — there was nowhere
    // to say so.
    //
    // Now each surface says it, and the three answers are all available:
    // not answered, passed through as it arrived, or routed to a dialect.
    expect(ROUTES).toMatch(/const DIALECTS: readonly Dialect\[\] = \["chat", "responses", "anthropic", "gemini"\]/);
    for (const value of ["chat", "responses", "anthropic", "gemini"]) {
      expect(ROUTES, `the ${value} dialect is not on offer`).toContain(`"${value}"`);
    }
    // And the three answers, each with the wording the operator needs.
    expect(ROUTES).toContain("admin.providers.routes.unsupported");
    expect(ROUTES).toContain("admin.providers.routes.passthrough");
    expect(ROUTES).toContain("admin.providers.routes.route");
  });

  it("and the surfaces it offers are the ones the gateway serves", () => {
    expect(SURFACES.map((s) => s.id)).toEqual([
      "openai-chat",
      "openai-responses",
      "anthropic-messages",
      "gemini-generate",
    ]);
    // The rows are rendered from that list, so a surface the gateway serves is
    // a row the operator can fill in.
    expect(ROUTES).toMatch(/SURFACES\.map\(/);
  });

  it("advanced mode does not render it, so nothing on screen can contradict it", () => {
    // The blocks are alternatives, not halves of one form. Rendering them
    // together is what let a switch say a set was off beside a list offering to
    // configure the same set; a branch makes that arrangement impossible.
    //
    // Boundary-aware: `indexOf("<ProviderSurfaceRoutes")` also finds
    // `<ProviderSurfaceRoutesGone`, so renaming the tag to hide it would sail
    // straight past a plain substring search.
    const at = (src: string, tag: string) => src.search(new RegExp(`${tag}[\\s>]`));
    expect(FORM, "the mode branch is gone").toMatch(
      /protocolMode === "simple"[\s\S]{0,240}<ProviderSurfaceRoutes/,
    );
    expect(FORM, "the advanced branch is gone").toMatch(
      /protocolMode === "advanced"[\s\S]{0,400}<ProviderInterfacesList/,
    );
    expect(at(FORM, "<ProviderModeSwitch"), "no mode switch").toBeGreaterThan(-1);

    for (const src of [EDIT, CREATE]) {
      expect(src, "this modal does not render the shared form").toMatch(/<ProviderForm\b/);
      // Neither block is re-introduced at the modal level, which is how they
      // drifted apart the first time.
      expect(at(src, "<ProviderSurfaceRoutes"), "a modal keeps its own route block").toBe(-1);
      expect(at(src, "<ProviderInterfacesList"), "a modal keeps its own rules list").toBe(-1);
    }
  });

  it("and the face flags are a summary of it, saved whichever mode is open", () => {
    // They are still columns the proxy routes on — the endpoints that are not
    // text generation read them, and they have no per-surface table of their
    // own — so they are written from the routes rather than left behind.
    const payload = read("src", "lib", "admin", "provider-payload.ts");
    expect(payload).toMatch(/openaiEnabled: derived\.openaiEnabled/);
    expect(payload).toMatch(/anthropicEnabled: derived\.anthropicEnabled/);
    expect(payload).toMatch(/export function facesFromRoutes/);
  });
});

describe("the two modes are exclusive, and say so", () => {
  it("both the editor and the create form offer them", () => {
    // Via the shared form, so "both" is now structural rather than a promise
    // about two files staying in step.
    for (const src of [EDIT, CREATE]) {
      expect(src).toMatch(/<ProviderForm\b/);
    }
    expect(FORM).toContain("ProviderModeSwitch");
    expect(FORM).toContain("ProviderSurfaceRoutes");
    expect(FORM).toContain("ProviderInterfacesList");
    // The third configuration — everything passed through untouched — is a
    // mode of the switch rather than a branch in the form: its explanation is
    // reference text on the select, so the form never renders it.
    expect(MODE).toContain("admin.providers.routes.mode.passthroughBody");
    expect(MODE).toContain("admin.providers.routes.passthroughNote");
    expect(MODE).toMatch(/labelHint=\{bodies\[mode\]\}/);
    expect(FORM).not.toContain("admin.providers.routes.passthroughNote");
  });

  it("is a native select with the selected mode's sentence under it", () => {
    // The modes were three cards; the rest of the admin uses a dropdown for a
    // choice of this kind, and three cards used the top of the dialog. The
    // explanation did not go with them: the selected mode's own body is the
    // select's hint.
    expect(MODE).toContain("<Select");
    expect(MODE).toMatch(/value=\{mode\}/);
    expect(MODE).toMatch(/admin\.providers\.modeLabel/);
    expect(MODE).not.toMatch(/admin\.textSpec\.mode\.current/);
    expect(MODE).toMatch(/admin\.textSpec\.mode\.simpleBody/);
    expect(MODE).toMatch(/admin\.textSpec\.mode\.advancedBody/);
  });

  it("and does not bring back the paragraphs the cards replaced", () => {
    expect(MODE).not.toMatch(/admin\.textSpec\.modeHint/);
    expect(DICTS["zh-CN"]["admin.textSpec.modeHint"]).toBeUndefined();
  });

  it("and the switch is inside the form in both places", () => {
    // Outside the form, switching would be a separate transaction from saving.
    expect(EDIT).toMatch(/<form onSubmit=\{handleSubmit\}[\s\S]*?<ProviderForm\b/);
    expect(CREATE).toMatch(/<form onSubmit=\{onSubmit\}[\s\S]*?<ProviderForm\b/);
  });

  it("the protocol is not a separate block, anywhere", () => {
    // It used to be a panel under the table, then a sibling list beside the
    // switches, and each arrangement needed something to reconcile the two.
    expect(PAGE).not.toContain("TextProtocolPanel");
    expect(PAGE).not.toMatch(/<TextProtocolField/);
    expect(PAGE).not.toMatch(/<ProviderInterfacesList/);
    expect(PAGE).not.toMatch(/<ProviderFacesField/);
  });
});

describe("the advanced half is a list, one entry per interface", () => {
  it("the surfaces the gateway actually serves", () => {
    expect(SURFACES.map((s) => s.id)).toEqual([
      "openai-chat",
      "openai-responses",
      "anthropic-messages",
      "gemini-generate",
    ]);
    // The Gemini surface exists now — `/v1beta/models/{model}:generateContent`
    // is a route the gateway serves — so a `gemini-generate` entry is a rule
    // that something selects, and it belongs in the picker.
    expect(SURFACES.some((s) => s.id === "gemini-generate")).toBe(true);
    const protocols = read("src", "lib", "protocol", "text-protocols.ts");
    expect(protocols).toMatch(
      /CONFIGURABLE_PROTOCOLS = \[\s*"openai-chat",\s*"openai-responses",\s*"anthropic-messages",\s*"gemini-generate",\s*\]/,
    );
    // The rules list no longer reads that list: a row *is* a surface, so it
    // renders whatever SURFACES declares. A second list of "what can be
    // configured" is the thing that drifted.
    const LIST = read("src", "app", "(admin)", "admin", "providers", "ProviderInterfacesList.tsx");
    expect(LIST).toMatch(/SURFACES\.map\(/);
    // And the gateway really has those three client surfaces.
    for (const route of ["v1/chat/completions", "v1/responses", "anthropic/v1/messages"]) {
      expect(() => read("src", "app", "api", ...route.split("/"), "route.ts"), route).not.toThrow();
    }
  });

  it("a provider can configure more than one", () => {
    const entries = [spec("openai-chat"), spec("anthropic-messages")];
    expect(specForSurface(readTextSpecs({ textSpecs: entries }), "openai-chat")?.protocol).toBe(
      "openai-chat",
    );
    expect(specForSurface(readTextSpecs({ textSpecs: entries }), "anthropic-messages")?.protocol).toBe(
      "anthropic-messages",
    );
  });

  it("each entry governs its own surface, and the proxy picks by surface", () => {
    // The whole point: a Chat-shaped rule must not be applied to an Anthropic
    // request, because the two name the same thing differently.
    const entries = [spec("openai-chat"), spec("anthropic-messages")];
    const stored = readTextSpecs({ textSpecs: entries });
    expect(specForSurface(stored, "openai-responses")).toBeNull();
    // Through the gate, which also decides whether that rule is in effect at
    // all: a provider whose active mode is simple keeps these and ignores them.
    expect(OPENAI).toMatch(/activeSpecFor\(provider, "openai-chat"\)/);
    expect(OPENAI).toMatch(/activeSpecFor\(provider, "openai-responses"\)/);
    expect(ANTHROPIC).toMatch(/activeSpecFor\(provider, "anthropic-messages"\)/);
  });

  it("no entry for a surface means the request is forwarded as sent", () => {
    expect(specForSurface(readTextSpecs({ textSpecs: [] }), "openai-chat")).toBeNull();
    expect(specForSurface(readTextSpecs({}), "openai-chat")).toBeNull();
  });

  it("gemini is in the picker, because something selects it now", () => {
    // The rule this file was corrected by still stands: an option nothing can
    // select is a lie, and a lie in a configuration UI costs more than the
    // option is worth. The endpoint is what changed — `/v1beta/models/{model}:
    // generateContent` exists, so the preset is offered rather than kept in
    // reserve.
    //
    // Asserted on the list itself, not on a comment about it.
    const protocols = read("src", "lib", "protocol", "text-protocols.ts");
    expect(protocols).toMatch(
      /CONFIGURABLE_PROTOCOLS = \[\s*"openai-chat",\s*"openai-responses",\s*"anthropic-messages",\s*"gemini-generate",\s*\] as const;/,
    );
    // And the route that selects it is really there.
    expect(read("src", "app", "api", "v1beta", "models", "[...path]", "route.ts")).toContain(
      "proxyGeminiGenerate",
    );
  });

  it("two entries for one protocol is refused, because one of them never runs", () => {
    // Which one wins is decided by array order — invisible to whoever is editing.
    const result = validateTextSpecs([spec("openai-chat"), spec("openai-chat")]);
    expect(result.ok).toBe(false);
    expect(result.ok ? "" : result.errors.join()).toMatch(/配置了两条/);
  });

  it("a malformed entry is named, and a bad list is refused", () => {
    const result = validateTextSpecs(["{not json"]);
    expect(result.ok).toBe(false);
    expect(result.ok ? "" : result.errors.join()).toMatch(/第 1 条/);
  });

  it("a bad entry in a row does not take the provider offline", () => {
    // The same row carries the key and the models. One malformed document must
    // not make a working provider unreachable; the editor is where it gets fixed.
    const entries = readTextSpecs({ textSpecs: ["{not json", spec("openai-chat")] });
    expect(entries).toHaveLength(1);
    expect(entries[0].protocol).toBe("openai-chat");
  });

  it("and a row written before the list existed still resolves", () => {
    // `ADD COLUMN` cannot drop the old one, so a legacy single document has to
    // keep working as a one-entry list rather than being orphaned.
    expect(SQLITE).toMatch(/row\.text_spec/);
    expect(SQLITE).toMatch(/legacy \? \[legacy\] : \[\]/);
  });
});

describe("the modes configure different fields of the same row", () => {
  it("the simple form's fields are sent whichever mode is open", () => {
    // The mode no longer wraps any field: the protocol list is additive. What
    // is sent is the shared builder's body in both cases.
    expect(PAYLOAD).toMatch(/export function buildProviderPayload/);
    for (const src of [EDIT, CREATE]) {
      expect(src).toMatch(/buildPayload\(/);
    }
  });

  it("so the mode only decides what is *shown*, never what is sent", () => {
    // This used to assert the opposite — that the edit form wraps its fields in
    // a `mode === "advanced" ? ... : ...` ternary. That is how the form got
    // hidden: the branch is a statement about what exists, and the "else" side
    // was the name, base URL, API key and the entire model table. The name of
    // this test was right and its assertion enforced the bug.
    //
    // The branch wraps *one block*, not the form: simple renders the route
    // table, advanced renders the rules. The fields are outside it, so
    // neither mode can hide the API key.
    expect(FORM).toMatch(
      /protocolMode === "simple"[\s\S]{0,240}<ProviderSurfaceRoutes/,
    );
    for (const field of ["admin.providers.create.apiKey", "admin.providers.create.baseUrl"]) {
      expect(FORM, `the ${field} field is not rendered by the form`).toContain(field);
    }
  });

  it("an invalid spec blocks the save and sends you to the mode that shows it", () => {
    // Otherwise the button reports a protocol problem while the simple form is
    // on screen, and the operator has no idea which box is wrong.
    for (const src of [EDIT, CREATE]) {
      expect(src).toMatch(/if \(!specVerdict\.ok\) \{[\s\S]*?setMode\("advanced"\)/);
    }
  });

  it("an empty list is how you go back to plain forwarding", () => {
    // `""` is not a valid spec; `[]` is the documented "no policy" state.
    expect(EDIT).toMatch(/textSpecs: values\.textSpecs/);
    expect(API_PATCH).toMatch(/textSpecs: z\s*\.array/);
  });

  it("a create with no protocol does not send the field at all", () => {
    // Two calls on one builder, differing only in this option — which is why
    // the two cannot drift: there is one body, and the difference is named.
    expect(CREATE).toMatch(/textSpecs: values\.textSpecs\.length \? values\.textSpecs : undefined/);
    expect(PAYLOAD).toMatch(/\.\.\.\(options\.textSpecs \? \{ textSpecs: options\.textSpecs \} : \{\}\)/);
  });
});

describe("the mode belongs to whoever is editing", () => {
  it("it is read from the row's own choice, never derived from its rules", () => {
    // Two things used to be true at once, and only one of them could be. The
    // mode was re-derived from the values on every load, so a provider with a
    // rule always reopened in advanced and a simple session could not be kept
    // there. But the payload never read the mode, so protecting it protected
    // nothing.
    //
    // Now it is a stored value: loaded from the row by the same resolver the
    // engine uses, and sent on save. So a provider switched to simple reopens in
    // simple because that is what it was saved as — not because the rules were
    // counted, and not because a default overrode the last choice.
    expect(HOOK).toMatch(/activeMode: activeModeOf\(provider\),/);
    // The derivation that made it impossible to leave: a count of rules standing
    // in for a decision.
    expect(HOOK).not.toMatch(/setMode\((modeForProvider|activeModeOf)\(/);
    expect(HOOK).not.toMatch(/activeMode:\s*provider\.textSpecs\?\.length/);
  });

  it("and it does not move under the operator while the form is open", () => {
    // The `4aee721` bug: click simple, and an unrelated re-render put it back.
    // `load` is the only writer now and the modal calls it on open and on id,
    // not on every render — so switching and staying switched still works, and
    // the guard for that is the modal's own effect keying, not this file.
    expect(EDIT).toMatch(/\}, \[open, provider\.id, load\]\);/);
    expect(EDIT).not.toMatch(/\}, \[open, provider, load\]\);/);
  });

  it("and the card reports how many interfaces are configured", () => {
    // The count is computed by the shared form from the list it holds, so both
    // modals show the same one.
    expect(FORM).toMatch(/interfaceCount=\{values\.textSpecs\.length\}/);
    expect(MODE).toMatch(/admin\.textSpec\.mode\.configured/);
  });

  it("while a new provider starts simple, because that is right for almost all of them", () => {
    // The new-provider form, not the edit form: an existing row is told what it
    // is, and a row that has never been saved has no opinion to report.
    expect(HOOK).toMatch(/textSpecs: \[\],\s*\n\s*activeMode: "simple",/);
  });
});

describe("the endpoint refuses an invalid spec on both verbs", () => {
  it("a patch and a create validate the same way", () => {
    for (const src of [API_PATCH, API_POST]) {
      expect(src).toMatch(/textSpecs: z\s*\.array[\s\S]*?superRefine/);
      expect(src).toMatch(/validateTextSpecs\(value \?\? \[\]\)/);
    }
  });

  it("and both actually store it", () => {
    // The bug this file's neighbour was written for, twice: the schema accepted
    // it, the route passed it on, and the statement did not name the column —
    // so a create answered 200 with nothing stored.
    expect(API_POST).toMatch(/textSpecs: parsed\.data\.textSpecs \?\? \[\]/);
    expect(DB).toMatch(/textSpecs: input\.textSpecs \?\? \[\],/);
    // The column list grew when the route table arrived (surface_routes,
    // protocol_mode, upstream_dialects); the order and the names around it are
    // what this assertion is about.
    expect(DB).toMatch(
      /anthropic_base_url, anthropic_mode,\n\s+text_specs, active_mode, surface_routes, protocol_mode,\n\s+upstream_dialects, realtime_url, created_at, updated_at\)/,
    );
    expect(DB).toMatch(/anthropic_enabled = \?, anthropic_base_url = \?, anthropic_mode = \?,\s+text_specs = \?/);
    // The old column is read, never written: it would make the value list and
    // the column list disagree, and `updated_at` would go in as undefined.
    expect(DB).not.toMatch(/text_spec,/);
  });
});

describe("the panel it replaced is gone", () => {
  it("the standalone component is no longer in the tree", () => {
    expect(() =>
      read("src", "app", "(admin)", "admin", "providers", "TextProtocolPanel.tsx"),
    ).toThrow();
  });

  it("and one judge serves the editor, the create form and the endpoint", () => {
    // The per-entry judge lives with the list that renders it; the whole-list
    // verdict is shared by both modals through the hook. One of each, not one
    // per form.
    const LIST = read("src", "app", "(admin)", "admin", "providers", "ProviderInterfacesList.tsx");
    expect(LIST).toMatch(/export function judgeTextSpec/);
    expect(HOOK).toMatch(/validateTextSpecs/);
    for (const src of [EDIT, CREATE]) {
      expect(src, "a modal judges the list on its own").not.toMatch(/validateTextSpecs/);
    }
  });
});
