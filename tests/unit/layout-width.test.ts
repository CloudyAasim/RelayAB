/**
 * tests/unit/layout-width.test.ts
 *
 * Unified width: logged-in content and the top bar inner row share a centred
 * 1200px cap while the bar background stays full-bleed; mobile keeps safe-area
 * padding and never truncates; reading stays narrower; the assistant keeps its
 * viewport height; homepage / footer caps do not regress.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");
const shell = read("src", "components", "layouts", "AuthenticatedLayout.tsx");
const section = read("src", "components", "layouts", "SectionPageLayout.tsx");
const globals = read("src", "app", "globals.css");
const home = read("src", "app", "page.tsx");
const footer = read("src", "components", "layouts", "Footer.tsx");
const chat = read("src", "app", "(user)", "dashboard", "assistant", "AssistantChat.tsx");
const workspace = read("src", "components", "shared", "ProviderWorkspace.tsx");
const frame = read("src", "components", "shared", "ProviderDetailFrame.tsx");

describe("unified 1200px work surface", () => {
  it("top bar inner row and page column share the centred cap", () => {
    expect(shell).toContain('max-w-[1200px]');
    expect(section).toContain('max-w-[1200px]');
    expect(section).not.toContain('max-w-[1440px]');
  });
  it("bar background stays full-bleed while the inner row is capped", () => {
    expect(shell).toContain('<header className="sticky top-0 z-30 border-b border-border bg-background">');
    expect(shell).toContain('mx-auto flex h-12 w-full max-w-[1200px] items-center gap-2 px-3 md:h-14');
  });
  it("mobile keeps safe-area padding and the 48px bar; no 320 truncation", () => {
    expect(shell).toContain("pb-[calc(4rem+env(safe-area-inset-bottom))]");
    expect(shell).toContain("h-12");
    expect(shell).toContain("md:h-14");
  });
  it("reading stays narrower; assistant height kept; home shares the 1200 cap; footer cap unchanged", () => {
    expect(globals).toContain(".prose {\n  max-width: 75ch;\n}");
    expect(chat).toContain("md:h-[calc(100dvh-3.5rem)]");
    expect(home).toContain("max-w-[1200px]");
    expect(footer).toContain("max-w-6xl");
  });
});

describe("provider workspace: one surface, current-only detail, safe fallbacks", () => {
  it("is a single split surface, not two cards", () => {
    expect(workspace).toContain("overflow-hidden rounded-lg border border-border bg-card md:flex-row md:items-stretch");
    expect(workspace).toContain("md:border-b-0 md:border-r");
    expect(frame).not.toContain("rounded-lg border border-border bg-card");
  });
  it("mounts only the current detail keyed by id; falls back to list when it goes", () => {
    expect(workspace).toContain("<div key={current}>{details[current]}</div>");
    expect(workspace).toContain("if (!current) setMobileDetail(false);");
    expect(workspace).toContain("labels.noMatch");
  });
  it("kind icons carry distinguishing tinted chips; address/key read as light rows", () => {
    expect(workspace).toContain("ICON_BG");
    expect(workspace).toContain("bg-primary/10 text-primary");
    expect(frame).toContain("bg-muted/40 px-3 py-2");
  });
});

describe("width reaches non-SectionPageLayout surfaces; real provider controls", () => {
  const overview = read("src", "app", "(admin)", "admin", "page.tsx");
  const userDocs = read("src", "app", "(user)", "dashboard", "docs", "UserDocsScreen.tsx");
  const adminDocs = read("src", "app", "(admin)", "admin", "docs", "AdminDocsScreen.tsx");
  const textPage = read("src", "app", "(admin)", "admin", "providers", "page.tsx");
  const textDetail = read("src", "app", "(admin)", "admin", "providers", "ProviderTextDetail.tsx");
  const switchC = read("src", "components", "shared", "ProviderEnableSwitch.tsx");
  const models = read("src", "components", "shared", "ProviderModelList.tsx");
  const actions = read("src", "app", "(admin)", "admin", "providers", "ProviderActions.tsx");
  const searchPage = read("src", "features", "admin", "providers", "search", "SearchProvidersPage.tsx");

  it("overview, assistant and both docs readers share the 1200 cap", () => {
    expect(overview).toContain('mx-auto w-full max-w-[1200px]');
    expect(overview).not.toContain('switchboard');
    expect(chat).toContain('mx-auto flex h-[calc(100vh-3rem)]');
    expect(chat).toContain('max-w-[1200px]');
    expect(userDocs).toContain('mx-auto w-full max-w-[1200px]');
    expect(adminDocs).toContain('mx-auto w-full max-w-[1200px]');
  });
  it("text provider has a real switch: busy-guarded, honest failure, refresh on success", () => {
    expect(textDetail).toContain("<ProviderEnableSwitch");
    expect(switchC).toContain("text: (id, input) => adminApi.providers.update(id, input)");
    expect(switchC).toContain("ENABLE_UPDATERS[kind](id, { enabled: next })");
    expect(switchC).toContain("if (busy) return;");
    expect(switchC).toContain("router.refresh();");
    expect(switchC).toContain("setError(");
  });
  it("model mapping rows collapse + search; sync reuses the edit flow via handle", () => {
    expect(models).toContain("<details open");
    expect(models).toContain("Object.entries(mapping)");
    expect(models).toContain("onSync");
    expect(textDetail).toContain("actions.current?.openEdit()");
    expect(actions).toContain("export interface ProviderActionsHandle");
    expect(actions).toContain("useImperativeHandle");
  });
  it("empty states use real keys; search label not duplicated as placeholder", () => {
    expect(textPage).toContain('t("admin.providers.empty.title")');
    expect(textPage).not.toContain('t("admin.providers.empty")');
    expect(searchPage).toContain('t("admin.searchProviders.emptyHint")');
    expect(workspace).not.toContain("placeholder={labels.search}");
    expect(workspace).toContain("label={labels.search}");
  });
});

describe("right-side controls are real, not visual placeholders", () => {
  const textDetail = read("src", "app", "(admin)", "admin", "providers", "ProviderTextDetail.tsx");
  const models = read("src", "components", "shared", "ProviderModelList.tsx");
  const frame = read("src", "components", "shared", "ProviderDetailFrame.tsx");
  const actions = read("src", "app", "(admin)", "admin", "providers", "ProviderActions.tsx");
  it("key row carries real edit-key + test controls; address row a real edit gear", () => {
    expect(frame).toContain("addressAction");
    expect(frame).toContain("keyAction");
    expect(textDetail).toContain("actions.current?.runTest()");
    expect(textDetail).toContain("<KeyRound");
    expect(textDetail).toContain('t("admin.providers.test")');
  });
  it("model rows carry real edit + confirmed remove; header add opens the edit flow", () => {
    expect(models).toContain("onRemove(client)");
    expect(models).toContain("<Plus");
    expect(textDetail).toContain("<ConfirmDialog");
    expect(textDetail).toContain("delete next[removeTarget];");
    expect(textDetail).toContain("adminApi.providers.update(id, { modelMapping: next, modelConfigs: nextConfigs })");
    expect(textDetail).toContain("delete nextConfigs[removeTarget];");
    expect(actions).toContain("runTest: () => void runTest()");
  });
});

