/**
 * tests/unit/provider-controls.test.ts
 *
 * Text-provider controls stay real and reachable: the add button opens the
 * shared ProviderForm modal; the right-hand icon actions carry tooltips +
 * aria-labels and >=40px targets; health switch / test / sync / edit / delete
 * keep their business behaviour with in-place errors and keyboard access;
 * the key is a boolean only; search covers name and ID with a status filter.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");
const actions = read("src", "app", "(admin)", "admin", "providers", "ProviderActions.tsx");
const create = read("src", "app", "(admin)", "admin", "providers", "CreateProviderButton.tsx");
const detail = read("src", "app", "(admin)", "admin", "providers", "ProviderTextDetail.tsx");
const models = read("src", "components", "shared", "ProviderModelList.tsx");
const ws = read("src", "components", "shared", "ProviderWorkspace.tsx");
const sw = read("src", "components", "shared", "ProviderEnableSwitch.tsx");
const page = read("src", "app", "(admin)", "admin", "providers", "page.tsx");

describe("add / edit / test / delete / sync remain real", () => {
  it("add opens the shared ProviderForm in a modal", () => {
    expect(create).toContain("<Modal");
    expect(create).toContain("<ProviderForm");
    expect(create).toContain("setOpen(true)");
  });
  it("icon actions have tooltip + aria-label and >=40px targets", () => {
    expect(actions).toContain("<TooltipProvider");
    expect(actions).toContain("<TooltipTrigger asChild>");
    expect(actions).toContain("<TooltipContent>");
    expect(actions).toContain('aria-label={t("admin.providers.test")}');
    expect(actions).toContain('aria-label={t("common.edit")}');
    expect(actions).toContain('aria-label={t("common.delete")}');
    expect(actions).toContain("h-10 w-10 sm:h-10 sm:w-10");
  });
  it("health switch is busy-guarded, honest and refreshes; test/edit/delete/sync intact", () => {
    expect(sw).toContain("if (busy) return;");
    expect(sw).toContain("text: (id, input) => adminApi.providers.update(id, input)");
    expect(sw).toContain("ENABLE_UPDATERS[kind](id, { enabled: next })");
    expect(sw).toContain("router.refresh();");
    expect(actions).toContain("async function runTest");
    expect(actions).toContain("async function openEdit");
    expect(actions).toContain("async function confirmRemove");
    expect(actions).toContain("syncModels");
    expect(detail).toContain("readOnly");
    expect(models).toContain("onRemove?.(client)");
    expect(models).toContain("onSync");
  });
  it("key stays a boolean; mapping rows show real values and provider status", () => {
    expect(page).toContain("keyConfigured={Boolean(p.encryptedApiKey)}");
    expect(page).not.toContain("keyConfigured={p.apiKey}");
    expect(models).toContain("Object.entries(mapping)");
    expect(models).toContain("{status}");
    expect(detail).toContain("<Badge tone={enabled ? \"success\" : \"neutral\"}>");
  });
  it("search covers name and ID, status filter and add entry exist; mobile edits visible", () => {
    expect(ws).toContain("item.name.toLowerCase().includes(q)");
    expect(ws).toContain("item.id.toLowerCase().includes(q)");
    expect(ws).toContain('filter === "enabled" ? item.enabled : !item.enabled');
    expect(ws).toContain("addSlot");
    expect(models).toContain("h-10 w-10");
    expect(read("src", "components", "shared", "ProviderDetailFrame.tsx")).toContain("flex flex-wrap items-center gap-2");
  });
});

describe("workspace truth: fallback, empty vs miss, switch follows props, sync direct", () => {
  const ws = read("src", "components", "shared", "ProviderWorkspace.tsx");
  const sw = read("src", "components", "shared", "ProviderEnableSwitch.tsx");
  const detail = read("src", "app", "(admin)", "admin", "providers", "ProviderTextDetail.tsx");
  const actions = read("src", "app", "(admin)", "admin", "providers", "ProviderActions.tsx");
  const shots = read("scripts", "ui-screenshots.cjs");
const detailFrame = read("src", "components", "shared", "ProviderDetailFrame.tsx");
  it("deleting / filtering the selected row returns phones to the list", () => {
    expect(ws).toContain("if (selected && !selectedVisible) {");
    expect(ws).toContain("setSelected(null);");
    expect(ws).toContain("setMobileDetail(false);");
  });
  it("empty directory and search miss read differently", () => {
    expect(ws).toContain("items.length === 0 ? labels.empty : labels.noMatch");
    expect(ws).toContain("empty: string;");
  });
  it("switch follows refreshed props, not just first paint", () => {
    expect(sw).toContain("useEffect(() => setOn(enabled), [enabled]);");
  });
  it("the text detail is a read-only preview; model editing lives in the top edit flow", () => {
    expect(detail).toContain("readOnly");
    expect(detail).not.toContain("ConfirmDialog");
    expect(detail).not.toContain("removeTarget");
    expect(actions).toContain("async function confirmRemove");
    expect(actions).toContain("syncModels");
  });
  it("sync enters the existing sync flow directly with user confirmation", () => {
    expect(actions).toContain("openSync: () => {");
    expect(actions).toContain("setAutoSync(true);");
    expect(actions).toContain("if (!open || !autoSync) {");
    expect(actions).toContain("void syncModels();");
    expect(detail).toContain("readOnly");
  });
  it("screenshots seed two providers, assert detail follows, select before mobile actions", () => {
    expect(shots).toContain("UI 审计媒体二");
    expect(shots).toContain('throw new Error("admin-provider-switch needs two seeded providers")');
    expect(shots).toContain("detail did not follow selection");
    expect(shots).toContain('page.locator("#provider-detail-name")');
    expect(detailFrame).toContain('id="provider-detail-name"');
    expect(shots).toContain("function selectProviderThenTitle(title)");
    expect(shots).toContain("selectProviderThenTitle(");
  });
});
