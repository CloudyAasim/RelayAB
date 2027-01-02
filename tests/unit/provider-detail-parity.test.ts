/**
 * tests/unit/provider-detail-parity.test.ts
 *
 * The provider workspace refactor leaves every kind with the same real
 * controls: one kind-dispatched enable switch in the detail frame, real
 * trailing edit/test controls, an optional key row for credential-less kinds,
 * and honest per-row facts (the plan's mirrored primary address, the search
 * backend's unusable reason). Guards verify the new owners and behaviour.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");

describe("provider detail parity: one real switch, real trailing controls, honest rows", () => {
  const sw = read("src", "components", "shared", "ProviderEnableSwitch.tsx");
  const frame = read("src", "components", "shared", "ProviderDetailFrame.tsx");
  const models = read("src", "components", "shared", "ProviderModelList.tsx");

  it("enable switch dispatches by serializable kind across all five kinds", () => {
    for (const kind of ["text", "media", "search", "other", "plans"]) {
      expect(sw).toContain(`${kind}: (id, input) =>`);
    }
    expect(sw).toContain("ENABLE_UPDATERS[kind](id, { enabled: next })");
    expect(sw).toContain("if (busy) return;");
    expect(sw).toContain("router.refresh();");
  });

  it("detail frame can omit the key row for credential-less kinds", () => {
    expect(frame).toContain("keyLabel?: string;");
    expect(frame).toContain("{keyLabel != null && (");
  });

  it("model list sync is optional and rows can carry extra facts", () => {
    expect(models).toContain("onSync?: () => void;");
    expect(models).toContain("{onSync && (");
    expect(models).toContain("meta?: Record<string, ReactNode>;");
  });

  it("plans detail uses the real switch and the mirrored primary address, not the first upstream", () => {
    const detail = read("src", "features", "admin", "providers", "plans", "PlanProviderDetail.tsx");
    const page = read("src", "features", "admin", "providers", "plans", "PlansPage.tsx");
    const actions = read("src", "features", "admin", "providers", "plans", "PlanActions.tsx");
    expect(page).toContain("<PlanProviderDetail");
    expect(detail).toContain('kind="plans"');
    expect(detail).toContain("address={plan.baseUrl}");
    expect(detail).not.toContain("upstreams[0]");
    expect(actions).not.toContain("PowerOff");
    expect(actions).toContain("openEdit: () => setEditOpen(true)");
  });

  it("search detail uses the real switch, says the unusable reason, and keeps the confirmed test", () => {
    const detail = read("src", "features", "admin", "providers", "search", "SearchProviderDetail.tsx");
    const page = read("src", "features", "admin", "providers", "search", "SearchProvidersPage.tsx");
    const actions = read("src", "features", "admin", "providers", "search", "SearchProviderActions.tsx");
    expect(page).toContain("<SearchProviderDetail");
    expect(page).toContain("unusableReason={unusable.get(p.id) ?? null}");
    expect(detail).toContain('kind="search"');
    expect(detail).toContain("{unusableReason && (");
    expect(detail).toContain("actions.current?.runTest()");
    expect(actions).toContain("<SearchProviderTestModal");
    expect(actions).not.toContain("PowerOff");
    // A drifted spec offers a one-click fix that opens the editor on the template.
    expect(actions).toContain("openEditWithTemplate");
    expect(detail).toContain('drift?.kind === "differs"');
    expect(detail).toContain("openEditWithTemplate(drift.templateId)");
  });

  it("media detail uses the real switch and a model list that preserves pricing on remove", () => {
    const detail = read("src", "features", "admin", "providers", "media", "MediaProviderDetail.tsx");
    const page = read("src", "features", "admin", "providers", "media", "MediaProvidersPage.tsx");
    const actions = read("src", "features", "admin", "providers", "media", "MediaProviderActions.tsx");
    expect(page).toContain("<MediaProviderDetail");
    expect(detail).toContain('kind="media"');
    expect(detail).toContain("<ProviderModelList");
    expect(detail).toContain("const next = { ...provider.models };");
    expect(detail).toContain("delete next[removeTarget];");
    expect(detail).toContain("{ models: next }");
    expect(actions).not.toContain("PowerOff");
  });

  it("other detail hides the credential row and shows the full weighted pool", () => {
    const detail = read("src", "features", "admin", "providers", "other", "OtherProviderDetail.tsx");
    const page = read("src", "features", "admin", "providers", "other", "OtherProvidersPage.tsx");
    const actions = read("src", "features", "admin", "providers", "other", "OtherProviderActions.tsx");
    expect(page).toContain("<OtherProviderDetail");
    expect(detail).toContain('kind="other"');
    expect(detail).not.toContain("keyLabel=");
    expect(detail).toContain("pool.map");
    expect(detail).toContain("entry.weight");
    expect(actions).not.toContain("PowerOff");
  });
});