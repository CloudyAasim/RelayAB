/**
 * 其它服务商 configuration: the service type selector and the forced request
 * parameters (thinking level/switch and friends) that make a translation
 * service fast.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DICTS } from "@/lib/i18n/dict";

const read = (...p: string[]) => readFileSync(join(process.cwd(), ...p), "utf-8");

describe("其它服务商 configuration", () => {
  const form = read(
    "src",
    "features", "admin", "providers", "other", "OtherProviderForm.tsx",
  );
  const other = read("src", "features", "admin", "providers", "other", "OtherProvidersPage.tsx");
  const otherDetail = read("src", "features", "admin", "providers", "other", "OtherProviderDetail.tsx");
  const createRoute = read("src", "app", "api", "admin", "plans", "route.ts");
  const patchRoute = read("src", "app", "api", "admin", "plans", "[id]", "route.ts");

  it("offers a service type selection on the other-provider form", () => {
    expect(form).toContain('id="plan-local-type"');
    expect(form).toContain("LOCAL_PLAN_TYPES");
    expect(form).toContain("admin.plans.localType");
    expect(otherDetail).toContain("admin.plans.localType");
    expect(otherDetail).toContain("localPlanTypeOf");
    // The pool column stays one line however many models are configured.
    expect(otherDetail).toContain("pool.map");
    expect(otherDetail).toContain("entry.weight");
    expect(otherDetail).toContain("admin.plans.pool.weight");
    expect(DICTS["zh-CN"]["admin.plans.localType.translation"]).toBe("快速高并发翻译");
    expect(DICTS.en["admin.plans.localType.translation"]).toMatch(/Fast high-concurrency translation/);
    expect(DICTS["zh-CN"]["admin.plans.localType.general"]).toBeTruthy();
    expect(DICTS.en["admin.plans.localType.general"]).toBeTruthy();
  });

  it("exposes thinking level and other forced parameters per pool model", () => {
    const editor = read(
      "src",
      "features", "admin", "providers", "other", "PoolParametersEditor.tsx",
    );
    expect(editor).toContain("admin.plans.parameters.reasoningEffort");
    expect(editor).toContain("admin.plans.parameters.thinkingType");
    expect(editor).toContain("admin.plans.parameters.extra");
    expect(editor).toContain("pool-${rowKey}-reasoning-effort");
    expect(editor).toContain("pool-${rowKey}-thinking-type");
    expect(editor).toContain("buildLocalPlanParameters");
    expect(editor).toContain("readLocalPlanParameterDraft");
    expect(form).toContain("PoolParametersEditor");
    expect(form).toContain("row.parameters");
    expect(form).toContain("payload.localType");
    expect(form).not.toContain('id="plan-reasoning-effort"');
    expect(form).not.toContain("payload.parameters");
    expect(DICTS["zh-CN"]["admin.plans.parameters.reasoningEffort"]).toBe("思考等级");
    expect(DICTS.en["admin.plans.parameters.reasoningEffort"]).toBeTruthy();
  });

  it("accepts and validates both fields through the admin API", () => {
    for (const source of [createRoute, patchRoute]) {
      expect(source).toContain("localType");
      expect(source).toContain("PlanPoolInput");
    }
  });
});
