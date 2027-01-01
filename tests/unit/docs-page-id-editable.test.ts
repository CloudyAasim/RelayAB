/**
 * tests/unit/docs-page-id-editable.test.ts
 *
 * The page id is editable only while the row is still unsaved. These tests
 * exercise the production row/save helpers directly, including typing the first
 * character, correction, moving, folding, failure, success, and an edit made
 * while a save request is still in flight.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { translate } from "@/lib/i18n/dict";
import {
  addDocPageRow,
  applyDocPagesSaveResult,
  docPageProblems,
  docPageRows,
  docsPagesPayload,
  docPagesSavePlan,
  idLocked,
  moveDocPageRow,
  patchDocPageRow,
} from "@/app/(admin)/admin/settings/DocsPagesForm";

const t = (key: string) => translate("zh-CN", key);
const FORM = readFileSync(
  join(process.cwd(), "src", "app", "(admin)", "admin", "settings", "DocsPagesForm.tsx"),
  "utf8",
);

function editableDraft() {
  const stored = docPageRows([
    { id: "existing", title: "Existing", body: "Existing body", order: 0 },
  ]);
  let rows = addDocPageRow(stored, "page-1");
  rows = patchDocPageRow(rows, "page-1", {
    id: " rate-limits ",
    title: " Limits ",
    body: "Full body",
    hidden: true,
  });
  rows = addDocPageRow(rows, "page-2");
  return { rows, plan: docPagesSavePlan(rows) };
}

describe("a custom page id stays editable until it is saved", () => {
  it("keeps a new row editable through typing, correction, fold and move", () => {
    const stored = docPageRows([
      { id: "existing", title: "Existing", body: "Old body", order: 0 },
    ]);
    expect(idLocked(stored[0])).toBe(true);

    let rows = addDocPageRow(stored, "page-1");
    expect(idLocked(rows[1])).toBe(false);

    rows = patchDocPageRow(rows, "page-1", { id: "r" });
    expect(idLocked(rows[1])).toBe(false);

    rows = patchDocPageRow(rows, "page-1", {
      id: "rate-limits",
      title: "Limits",
      body: "Full body",
    });
    expect(idLocked(rows[1])).toBe(false);

    rows = patchDocPageRow(rows, "page-1", { open: false });
    expect(idLocked(rows[1])).toBe(false);

    rows = moveDocPageRow(rows, 1, -1);
    expect(rows[0].rowKey).toBe("page-1");
    expect(rows[0].id).toBe("rate-limits");
    expect(rows[0].body).toBe("Full body");
    expect(idLocked(rows[0])).toBe(false);
    expect(idLocked(rows[1])).toBe(true);
  });

  it("reads the lock from persisted state, never from the current input text", () => {
    expect(idLocked({ persistedId: "rate-limits" })).toBe(true);
    expect(idLocked({ persistedId: null })).toBe(false);

    const draft = patchDocPageRow(docPageRows([]), "missing", { id: "rate-limits" });
    expect(draft).toEqual([]);

    const typed = addDocPageRow(docPageRows([]), "page-0");
    expect(idLocked(typed[0])).toBe(false);
    expect(idLocked(patchDocPageRow(typed, "page-0", { id: "rate-limits" })[0])).toBe(false);
  });
});

describe("the editor layout and save guard stay usable", () => {
  it("stacks id and title on narrow screens and blocks duplicate saves while pending", () => {
    expect(FORM).toContain('className="grid gap-3 sm:grid-cols-2"');
    expect(FORM).not.toContain("min-w-40");
    expect(FORM).toContain("if (busy || !pagesOk) return;");
    expect(FORM).toContain("aria-busy={busy || undefined}");
    expect(FORM).toContain("defaultOpen");
  });
});

describe("one save snapshots exactly what was submitted", () => {
  it("sends API fields only, with body and order preserved", () => {
    const { plan } = editableDraft();
    expect(plan.payload).toEqual({
      docPages: [
        { id: "existing", title: "Existing", body: "Existing body", order: 0 },
        { id: "rate-limits", title: "Limits", body: "Full body", hidden: true, order: 1 },
      ],
    });

    const wire = JSON.stringify(plan.payload);
    expect(wire).not.toContain("rowKey");
    expect(wire).not.toContain("persistedId");
    expect(wire).not.toContain('"open"');
    expect(wire).not.toContain("page-1");
  });

  it("keeps drafts editable on failure and locks submitted rows on success", () => {
    const { rows, plan } = editableDraft();

    const failed = applyDocPagesSaveResult(rows, plan, false);
    expect(idLocked(failed[1])).toBe(false);
    expect(failed[1].id).toBe(" rate-limits ");

    const saved = applyDocPagesSaveResult(rows, plan, true);
    expect(idLocked(saved[0])).toBe(true);
    expect(idLocked(saved[1])).toBe(true);
    expect(saved[1].persistedId).toBe("rate-limits");
    expect(idLocked(saved[2])).toBe(false);
    expect(saved[2].id).toBe("");
  });

  it("does not lock a changed id or lose the row key when the row moves mid-save", () => {
    const { rows, plan } = editableDraft();

    const edited = patchDocPageRow(rows, "page-1", { id: "rate-limits-v2" });
    const editedResult = applyDocPagesSaveResult(edited, plan, true).find(
      (row) => row.rowKey === "page-1",
    );
    expect(editedResult?.id).toBe("rate-limits-v2");
    expect(editedResult && idLocked(editedResult)).toBe(false);

    const moved = moveDocPageRow(rows, 1, 1);
    const movedResult = applyDocPagesSaveResult(moved, plan, true).find(
      (row) => row.rowKey === "page-1",
    );
    expect(movedResult?.id).toBe(" rate-limits ");
    expect(movedResult && idLocked(movedResult)).toBe(true);
  });
});

describe("blank and duplicate rows are validated before saving", () => {
  it("allows blank rows, reports duplicates and rejects invalid ids", () => {
    const problems = docPageProblems(
      [
        { id: "ok", title: "OK", body: "" },
        { id: "", title: "", body: "" },
        { id: "ok", title: "Duplicate", body: "" },
        { id: "Bad Id", title: "Bad", body: "" },
        { id: "missing-title", title: "", body: "body" },
      ],
      t,
    );

    expect(problems[0]).toBe(t("admin.docsSettings.pageDuplicate"));
    expect(problems[1]).toBeNull();
    expect(problems[2]).toBe(t("admin.docsSettings.pageDuplicate"));
    expect(problems[3]).toBe(t("admin.docsSettings.pageInvalidId"));
    expect(problems[4]).toBe(t("admin.docsSettings.pageInvalidId"));
  });
});

describe("a named page survives the payload builder", () => {
  it("trims values and keeps hidden and order", () => {
    expect(
      docsPagesPayload([
        { id: " rate-limits ", title: " Limits ", body: "Full body", hidden: true, order: 3 },
      ]),
    ).toEqual({
      docPages: [{ id: "rate-limits", title: "Limits", body: "Full body", hidden: true, order: 3 }],
    });
  });

  it("drops blank rows without blocking the rows around them", () => {
    expect(
      docsPagesPayload([
        { id: "a", title: "A", body: "" },
        { id: "", title: "", body: "" },
        { id: "b", title: "B", body: "" },
      ]).docPages,
    ).toHaveLength(2);
  });
});
