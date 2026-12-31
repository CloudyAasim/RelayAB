/**
 * tests/unit/user-ui-consistency.test.ts
 *
 * The user-facing screens follow the same layout language the admin screens
 * were cleaned up to: one consistent card rhythm, no box inside a card, one
 * page header carrying the page's controls, and no filler subtitle that says
 * what the title already said.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DICTS } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf8");

describe("user dashboard settings", () => {
  const page = read("src", "app", "(user)", "dashboard", "settings", "page.tsx");

  it("stacks its task cards in one column without a nested grid", () => {
    expect(page).toContain("space-y-4");
    expect(page).not.toContain("lg:grid-cols-2");
    expect(page).not.toContain("space-y-6");
  });

  it("folds every card by default and keeps form state, like the admin settings page", () => {
    expect(page).toContain("CollapsibleCard");
    expect(page).not.toMatch(/defaultOpen=\{?true\}?/);
    expect(page).not.toContain("<Card");
    expect((page.match(/<CollapsibleCard[\s\S]*?>/g) ?? []).filter((c) => c.includes("keepMounted")).length).toBe(3);
  });

  it("does not repeat the site information card in account settings", () => {
    expect(page).not.toContain('t("settings.site.title")');
    expect(page).not.toContain("brand.description");
    expect(page).not.toContain("brand.supportContact");
    expect(page).not.toContain("settings.profile.desc");
    expect(page).not.toContain("settings.timezone.desc");
  });
});

describe("plans page", () => {
  const page = read("src", "app", "(user)", "dashboard", "plans", "page.tsx");
  const card = read("src", "app", "(user)", "dashboard", "plans", "PlanCard.tsx");

  it("puts the range switch inside the plan card's usage block, not in the page header", () => {
    expect(page).not.toMatch(/<SectionPageLayout\.Actions>[\s\S]{0,900}?<UsageViewTabs/);
    expect(page).toMatch(/usageSlot=\{[\s\S]{0,900}?<UsageViewTabs[\s\S]{0,900}?<UsageReportView/);
    // The empty state is still the page's own, not hidden behind the picker.
    expect(page).toContain("<EmptyState");
    expect(page).toContain("dashboard.plans.applicable");
  });

  it("uses flat sections inside the plan card rather than boxes in a box", () => {
    expect(card).not.toContain("rounded-md border border-border bg-muted/20");
    expect(card).toMatch(new RegExp("border-t border-border pt-1\.5"));
    // The nested key table still scrolls instead of squeezing columns.
    expect(card).toContain("overflow-x-auto");
  });
});

describe("models workspace", () => {
  const workspace = read(
    "src",
    "app",
    "(user)",
    "dashboard",
    "models",
    "ModelsWorkspace.tsx",
  );

  it("switches tabs with the same segmented control as the docs panel", () => {
    expect(workspace).toMatch(/role="tablist"[\s\S]{0,120}rounded-lg bg-muted p-1/);
    expect(workspace).toContain("bg-card font-medium text-foreground shadow-sm");
    // The old underline strip read like a second page header inside the card.
    expect(workspace).not.toContain("border-b-2 border-primary");
  });
});

describe("announcement detail", () => {
  const detail = read(
    "src",
    "app",
    "(user)",
    "dashboard",
    "announcements",
    "[id]",
    "page.tsx",
  );

  it("does not repeat the title with a filler description", () => {
    expect(detail).not.toContain('t("announcements.detail.description")');
    expect(detail).toContain("announcement.body");
  });
});

describe("model notes page", () => {
  const form = read("src", "app", "(admin)", "admin", "model-notes", "ModelConfigForm.tsx");
  const pages = read("src", "app", "(admin)", "admin", "settings", "DocsPagesForm.tsx");

  it("drops the two explanatory subtitles", () => {
    expect(form).not.toContain("admin.modelConfig.desc");
    expect(pages).not.toContain("admin.docsSettings.pagesDesc");
    for (const locale of ["zh-CN", "en"] as const) {
      expect(DICTS[locale]).not.toHaveProperty("admin.modelConfig.desc");
      expect(DICTS[locale]).not.toHaveProperty("admin.docsSettings.pagesDesc");
    }
  });

  it("does not show the written-notes count in the summary", () => {
    expect(form).not.toMatch(/\bannotated\b/);
    for (const locale of ["zh-CN", "en"] as const) {
      expect(DICTS[locale]["admin.modelConfig.summary"]).not.toMatch(/annotated|已写说明|with a note/);
      expect(DICTS[locale]["admin.modelConfig.summary"]).toContain("{total}");
      expect(DICTS[locale]["admin.modelConfig.summary"]).toContain("{disabled}");
    }
  });
});

describe("plans page: simplified and collapsible", () => {
  const page = read("src", "app", "(user)", "dashboard", "plans", "page.tsx");
  const card = read("src", "app", "(user)", "dashboard", "plans", "PlanCard.tsx");

  it("removes the long description and the empty-state explanation", () => {
    expect(page).not.toContain("dashboard.plans.desc");
    expect(page).not.toContain("dashboard.plans.empty.desc");
    for (const locale of ["zh-CN", "en"] as const) {
      expect(DICTS[locale]).not.toHaveProperty("dashboard.plans.desc");
      expect(DICTS[locale]).not.toHaveProperty("dashboard.plans.empty.desc");
    }
  });

  it("folds each plan so several plans stay scannable", () => {
    expect(card).toMatch(/defaultOpen\?: boolean/);
    expect(card).toMatch(/const \[open, setOpen\] = useState\(defaultOpen\)/);
    expect(card).toMatch(/aria-expanded=\{open\}/);
    expect(card).toMatch(/aria-controls=\{open \? bodyId : undefined\}/);
    expect(card).toMatch(/\{open && \(/);
    // The header still summarizes what is inside while folded.
    expect(card).toContain("headerSummary(labels, quota, keyCount)");
    // One plan has nothing to scan past and opens; several start folded.
    expect(page).toContain("defaultOpen={visible.length === 1}");
  });

  it("shows usage and the create action in the always-visible header", () => {
    const start = card.indexOf("<Card padded={false}>");
    const header = card.slice(start, card.indexOf("{open && (", start));
    expect(header).toContain("usageSummary");
    expect(header).toContain("<CreateKeyButton");
    expect(header).toContain("min-h-11");
    expect(header).toContain("focus-visible:ring-ring");
    expect(page).toContain("usageSummary={");
    expect(page).toContain("formatNumber(report.summary.totalTokens, locale)");
  });

  it("hides the range filter when no plan has a usage chart", () => {
    expect(page).toContain("const showRange = visible.some((plan) => planReports.has(plan.id));");
    expect(page).toMatch(/\{showRange && \(/);
  });

  it("removes the three long usage notes from the cards", () => {
    expect(card).not.toContain("notes.auth");
    expect(card).not.toContain("notes.billing");
    expect(card).not.toContain("notes.client");
    expect(page).not.toContain("docs.plans.auth");
    expect(page).not.toContain("dashboard.plans.client");
    for (const key of [
      "dashboard.plans.client",
      "dashboard.plans.localBilling",
      "dashboard.plans.localClient",
      "dashboard.plans.example",
    ]) {
      expect(DICTS["zh-CN"], `zh still has ${key}`).not.toHaveProperty(key);
      expect(DICTS.en, `en still has ${key}`).not.toHaveProperty(key);
    }
    // The documentation page still explains these in its plans chapter.
    expect(DICTS["zh-CN"]).toHaveProperty("docs.plans.auth");
  });

  it("packs quota, endpoints and keys densely instead of stacking tall blocks", () => {
    // Quota windows are two-up on wider cards and one line per bar.
    expect(card).toContain('"grid gap-x-3 gap-y-1"');
    // A single quota window fills the whole pane instead of half of a 2-col grid.
    expect(card).toContain("quota.windows.length > 1 && \"sm:grid-cols-2\"");
    expect(card).toMatch(/flex items-center gap-1\.5 text-xs[\s\S]{0,500}ProgressBar/);
    // Endpoints sit beside the quota block on wide screens (same row, hairline
    // divider) and fall back to a stacked pair when there is no quota to show.
    expect(card).toMatch(/lg:grid-cols-\[minmax\(0,1\.15fr\)_minmax\(0,1fr\)\]/);
    expect(card).toMatch(/<QuotaPanel quota=\{quota\} labels=\{labels\} \/>[\s\S]{0,400}?endpoints\.map/);
    expect(card).toContain("lg:border-l lg:border-t-0 lg:pl-3 lg:pt-0");
    expect(card).toMatch(/select-all break-all[^"]*font-mono text-xs/);
    // Long endpoints wrap inside the card instead of clipping off-screen on mobile.
    expect(card).not.toContain("select-all truncate font-mono text-xs");
    expect(card).not.toContain("endpoint.example");
    // Tight header/body padding.
    expect(card).toMatch(/px-2\.5 py-1\.5 text-left/);
    expect(card).toMatch(/border-t border-border px-2\.5 py-2 sm:px-3/);
    // The plan page itself keeps tight vertical rhythm and hides the always-zero
    // credits figure from the chart.
    expect(page).toContain('<SectionPageLayout headerInline className="space-y-4">');
    expect(page).toContain('<div className="space-y-2">');
    expect(page).toContain("hideCredits");
  });
});

describe("usage statistics visuals", () => {
  const chart = read("src", "components", "usage", "UsageBarChart.tsx");
  const hero = read("src", "components", "usage", "UsageHeroPanel.tsx");
  const heat = read("src", "components", "usage", "UsageHeatmap.tsx");
  const reportView = read("src", "components", "usage", "UsageReportView.tsx");
  const dashboard = read("src", "app", "(user)", "dashboard", "page.tsx");
  const admin = read("src", "app", "(admin)", "admin", "usage", "page.tsx");
  const plans = read("src", "app", "(user)", "dashboard", "plans", "page.tsx");

  it("uses the reference-style bar chart on usage pages and a compact variant in plan cards", () => {
    expect(chart).toContain('const plotHeight = compact ? "min-h-20" : "min-h-36 sm:min-h-40";');
    expect(chart).toContain('const axisWidth = compact ? "w-9 sm:w-14" : "w-10 sm:w-16";');
    // The chart stretches to the row height so it ends level with the heatmap.
    expect(chart).toContain("flex h-full min-h-0 flex-1 flex-col gap-1.5");
    expect(chart).toContain("relative flex min-h-0 flex-1 items-end border-b border-border");
    expect(reportView).toContain("flex min-w-0 flex-col");
    expect(chart).toMatch(/rounded-t-\[3px\] bg-primary/);
    expect(chart).toMatch(/border-t border-dashed border-border\/60/);
    expect(chart).toContain("labelIndexes");
    expect(chart).toContain("compact?: boolean");
  });

  it("shows the three-column hero: headline metric, share bar, cache hit rate", () => {
    expect(hero).toContain("UsageHeroPanel");
    expect(hero).toMatch(/bg-chart-1/);
    expect(hero).toContain("usage.share.title");
    expect(hero).toContain("usage.stat.cacheHit");
    expect(hero).toContain("cacheHitRate(summary)");
    expect(hero).toMatch(/lg:grid-cols-\[minmax\(0,1fr\)_minmax\(0,1\.25fr\)_minmax\(0,1fr\)\]/);
  });

  it("draws a calendar heatmap with per-bucket stats beside the trend", () => {
    expect(heat).toContain("usage.heat.title");
    expect(heat).toContain("weekdayLabels");
    expect(heat).toContain("CELL_LEVELS");
    expect(heat).toContain("usage.heat.total");
    expect(heat).toContain("usage.heat.activeDays");
    expect(heat).toContain("usage.heat.activeHours");
  });

  it("composes hero + trend + heatmap once in UsageReportView", () => {
    expect(reportView).toContain("<UsageHeroPanel");
    expect(reportView).toContain("<UsageHeatmap");
    expect(reportView).toContain("<UsageBarChart");
    expect(reportView).toMatch(/lg:grid-cols-\[minmax\(0,1\.6fr\)_minmax\(0,1fr\)\]/);
  });

  it("uses the shared report view on the dashboard, admin usage and plan cards", () => {
    for (const [name, src] of [
      ["dashboard", dashboard],
      ["admin usage", admin],
    ] as const) {
      expect(src, `${name} is missing the shared report view`).toContain("<UsageReportView");
      // Hand-rolling any of the three pieces again is how they drift apart.
      expect(src, `${name} hand-composes the hero`).not.toContain("<UsageHeroPanel");
      expect(src, `${name} hand-composes the heatmap`).not.toContain("<UsageHeatmap");
      expect(src, `${name} hand-composes the chart`).not.toContain("<UsageBarChart");
    }
    // The plan cards are the third place usage is shown: they must render the
    // same report (compact, inside the card) so a usage redesign reaches them.
    expect(plans, "plans page does not use the shared report view").toContain(
      "<UsageReportView",
    );
    expect(plans).toMatch(/<UsageReportView[\s\S]{0,1400}?compact[\s\S]{0,200}?embedded/);
    expect(plans).toContain("shareRows={");
  });

  it("keeps the chart's detail card and tap/focus accessibility", () => {
    expect(chart).toContain("tabIndex={0}");
    expect(chart).toContain("aria-pressed={isActive}");
    expect(chart).toContain("onMouseEnter={() => setHover(index)}");
    expect(chart).toContain("onFocus={() => setHover(index)}");
    expect(chart).toContain("tooltipAnchor(shownIndex)");
    expect(chart).toContain("w-max max-w-full");
  });
});

describe("assistant credential is discoverable and one click away", () => {
  const actions = read("src", "app", "(user)", "dashboard", "AssistantKeyActions.tsx");
  const dashboard = read("src", "app", "(user)", "dashboard", "page.tsx");
  const prompt = read("src", "app", "(user)", "dashboard", "AssistantCredentialPrompt.tsx");
  const chat = [
    read("src", "features", "assistant", "components", "Composer.tsx"),
    read("src", "features", "assistant", "hooks", "useAssistantSession.ts"),
  ].join("\n");
  const settings = read(
    "src",
    "app",
    "(user)",
    "dashboard",
    "assistant",
    "AssistantSettingsPanel.tsx",
  );
  const settingsNotice = read(
    "src",
    "app",
    "(user)",
    "dashboard",
    "assistant",
    "AssistantCredentialNotice.tsx",
  );
  const panel = read("src", "lib", "assistant", "CredentialPanel.tsx");

  it("keeps the single enable entry in the assistant row, not a duplicate top callout", () => {
    // The old top callout duplicated the row button; the row is now the one entry.
    expect(dashboard).not.toContain("<AssistantCredentialPrompt");
    expect(dashboard).toContain("assistantCredentialUsable");
    expect(actions).toMatch(/credentialState\.created \? "enable" : "create"/);
    // The row says in words what to do under the key's name, for both states.
    expect(dashboard).toContain("dashboard.assistantKey.rowHint");
    expect(dashboard).toContain("<AssistantCreateEntry");
  });

  it("the dashboard key row shows a labeled, primary create/enable button instead of only ⋮", () => {
    expect(actions).toContain("useCredentialStore()");
    expect(actions).toContain("needsCredential");
    expect(actions).toContain("initialNeeds");
    expect(actions).toMatch(/onClick=\{\(\) => void quickEnable\(\)\}/);
    expect(actions).toMatch(/dashboard\.assistantKey\.rowCreate/);
    expect(actions).toMatch(/assistant\.credential\.enableNow/);
    // Solid button, not an outlined secondary.
    expect(actions).not.toContain('variant="outline"');
    // The ⋮ menu remains for manage/rotate/remove.
    expect(actions).toContain("<AccountCredentialPanel plain");
  });

  it("names the action in plain words on every prompt surface", () => {
    for (const key of [
      "dashboard.assistantKey.promptTitle",
      "dashboard.assistantKey.promptDesc",
      "dashboard.assistantKey.promptAction",
      "dashboard.assistantKey.rowAction",
      "dashboard.assistantKey.rowHint",
      "dashboard.assistantKey.goAssistant",
    ]) {
      expect(DICTS["zh-CN"][key], key).toBeTruthy();
      expect(DICTS.en[key], key).toBeTruthy();
    }
    expect(DICTS["zh-CN"]["dashboard.assistantKey.promptAction"]).toContain("启用");
  });

  it("the chat surfaces one compact on-demand config guidance with inline create/enable", () => {
    expect(chat).toContain("accountCredentialBlocked");
    expect(chat).toContain("missingUpstream");
    // One merged details guidance, not two stacked banners.
    expect(chat).toContain("{(accountCredentialBlocked || missingUpstream) && (");
    expect(chat).toContain("<details");
    expect(chat).toMatch(/activateCredential\(\)/);
    expect(chat).toMatch(/credentialBusy === "create"/);
    expect(chat).toContain('href="/dashboard#assistant-key"');
  });

  it("the assistant settings and tester choice create or enable without leaving the page", () => {
    expect(settings).toMatch(/function activateCredential\(action: "create" \| "enable"\)/);
    expect(settings).toContain('activateCredential("create")');
    expect(settings).toContain('activateCredential("enable")');
    expect(panel).toContain("export function CredentialEnableControl");
    expect(panel).toMatch(/const action: CredentialAction = state\.created \? "enable" : "create";/);
    expect(panel).toMatch(/<CredentialEnableControl \/>/);
    expect(DICTS["zh-CN"]["assistant.credential.enabling"]).toBeTruthy();
    expect(DICTS.en["assistant.credential.enabling"]).toBeTruthy();
    for (const key of ["assistant.credential.chatBannerMissing", "assistant.credential.chatBannerOff"]) {
      expect(DICTS["zh-CN"][key], key).toBeTruthy();
      expect(DICTS.en[key], key).toBeTruthy();
    }
  });

  it("marks the assistant row distinctly in the key list", () => {
    expect(dashboard).toContain('<TR key="assistant" id="assistant-key"');
    expect(dashboard).toMatch(/<Sparkles className="h-3 w-3" aria-hidden \/>/);
    // A label chip marks the row; the whole row is not tinted.
    expect(dashboard).not.toMatch(/bg-primary\/\[0\.03\]/);
    expect(dashboard).toMatch(/rounded-sm bg-primary\/10 px-1\.5 py-0\.5/);
  });

  it("testers and the assistant prompt point at the marked AI assistant key", () => {
    expect(panel).toContain("assistant.credential.testNeeds");
    expect(panel).toContain("assistant.credential.viewKeyList");
    expect(panel).toContain('href="/dashboard#assistant-key"');
    expect(chat).toContain('href="/dashboard#assistant-key"');
    expect(settings).toContain("<CredentialNotice");
    expect(settingsNotice).toContain('href="/dashboard#assistant-key"');
    for (const [locale, text] of [
      ["zh-CN", DICTS["zh-CN"]["assistant.credential.testNeeds"]],
      ["zh-CN", DICTS["zh-CN"]["assistant.credential.chatBannerMissing"]],
      ["zh-CN", DICTS["zh-CN"]["assistant.settings.wayAccountOff"]],
    ] as const) {
      expect(text, locale).toContain("AI 助手专用");
      expect(text, locale).toContain("✨");
    }
    expect(DICTS.en["assistant.credential.testNeeds"]).toContain("AI assistant only");
    expect(DICTS["zh-CN"]["dashboard.assistantKey.rowHint"]).toContain("AI 助手凭证");
  });
});

describe("其它服务商 is kept out of the plans interface", () => {
  const shell = read("src", "components", "admin", "ProvidersShell.tsx");
  const other = read("src", "features", "admin", "providers", "other", "OtherProvidersPage.tsx");
  const otherForm = read(
    "src",
    "features", "admin", "providers", "other", "OtherProviderForm.tsx",
  );
  const otherCreate = read(
    "src",
    "features", "admin", "providers", "other", "CreateOtherProviderButton.tsx",
  );
  const otherActions = read(
    "src",
    "features", "admin", "providers", "other", "OtherProviderActions.tsx",
  );
  const plans = read("src", "features", "admin", "providers", "plans", "PlansPage.tsx");
  const planForm = read("src", "features", "admin", "providers", "plans", "PlanForm.tsx");
  const planActions = read("src", "features", "admin", "providers", "plans", "PlanActions.tsx");
  const createPlan = read("src", "features", "admin", "providers", "plans", "CreatePlanButton.tsx");
  const userPlans = read("src", "app", "(user)", "dashboard", "plans", "page.tsx");
  const planCard = read("src", "app", "(user)", "dashboard", "plans", "PlanCard.tsx");
  const layout = read("src", "lib", "navigation.ts");

  it("adds the 其它 tab at the same level as 文本 / 媒体 / 搜索 and keeps its UI there", () => {
    expect(DICTS["zh-CN"]["admin.providers.tabs.others"]).toBe("其它");
    expect(DICTS.en["admin.providers.tabs.others"]).toBe("Other");
    expect(shell).toMatch(/key: "others", href: "\/admin\/providers\/other"/);
    expect(layout).toContain('"/admin/providers/other"');
    expect(other).toContain('active="others"');
    expect(other).toContain("<CreateOtherProviderButton providers={providerOptions} />");
    expect(other).toContain("<OtherProviderActions plan={service} providers={providerOptions} />");
    expect(other).toContain(".filter(isLocalPlan)");
    expect(otherForm).toContain('kind: "local"');
    expect(otherForm).toContain("admin.plans.localType");
    expect(otherCreate).toContain('t("admin.plans.new.otherTitle")');
    expect(otherActions).toContain('t("admin.plans.editOther")');
    expect(DICTS["zh-CN"]["admin.plans.new.otherTitle"]).toBe("添加其它服务");
    expect(DICTS["zh-CN"]["admin.plans.editOther"]).toBe("编辑其它服务");
    expect(DICTS["zh-CN"]["admin.otherProviders.empty.title"]).toBe("还没有其它服务。");
  });

  it("keeps 其它服务商 out of both admin and user plans pages", () => {
    expect(plans).toContain(".filter((plan) => !isLocalPlan(plan))");
    expect(plans).not.toContain("providerOptions");
    expect(planForm).not.toContain("localOnly");
    expect(planForm).not.toContain("localModel");
    expect(planForm).not.toContain("PoolParametersEditor");
    expect(planActions).not.toContain("localOnly");
    expect(createPlan).not.toContain("localOnly");
    expect(userPlans).toContain("!isLocalPlan(p)");
    expect(userPlans).not.toContain("localModel");
    expect(userPlans).not.toContain("dashboard.plans.modelName");
    expect(planCard).not.toMatch(/modelName/);
    expect(planCard).not.toContain("local plan");
  });

  it("removes the translation-service wording from plans i18n and docs", () => {
    expect(DICTS["zh-CN"]["admin.plans.kind.local"]).toBeUndefined();
    expect(DICTS.en["admin.plans.kind.local"]).toBeUndefined();
    expect(DICTS["zh-CN"]["dashboard.plans.modelName"]).toBeUndefined();
    expect(DICTS["zh-CN"]["admin.docs.plans.title"]).not.toContain("高并发翻译服务");
    expect(DICTS.en["admin.docs.plans.title"]).not.toMatch(/translation service/i);
    expect(DICTS["zh-CN"]["docs.plans.line1"]).not.toContain("高并发翻译服务");
    expect(DICTS.en["docs.plans.line1"]).not.toMatch(/translation service/i);
    expect(DICTS["zh-CN"]["docs.plans.desc"]).not.toContain("本地模型池");
  });
});


describe("dashboard balance band", () => {
  const allocation = read("src", "app", "(user)", "dashboard", "AllocationSummary.tsx");
  const dashboard = read("src", "app", "(user)", "dashboard", "page.tsx");

  it("labels the balance simply 余额 and drops the active-key row", () => {
    expect(DICTS["zh-CN"]["dashboard.pool.title"]).toBe("余额");
    expect(DICTS.en["dashboard.pool.title"]).toBe("Balance");
    expect(allocation).toContain('t("dashboard.pool.title")');
    expect(allocation).not.toContain("dashboard.allocation.activeKeys");
    expect(allocation).not.toContain("maxActiveKeys");
    expect(allocation).not.toContain("activeKeyCount");
    for (const locale of ["zh-CN", "en"] as const) {
      expect(DICTS[locale]).not.toHaveProperty("dashboard.allocation.activeKeys");
    }
    expect(dashboard).not.toContain("activeKeyCount={keys.filter");
  });
});
