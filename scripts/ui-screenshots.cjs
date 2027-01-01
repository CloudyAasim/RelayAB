/**
 * scripts/ui-screenshots.cjs
 *
 * Capture every screen at desktop and phone widths, so a UI change can be
 * looked at instead of inferred from markup.
 *
 * Two passes:
 *   - **pages** — each route, as the role that may open it;
 *   - **scenes** — the sub-surfaces inside those pages: the assistant's settings
 *     drawer and thread list, the create dialogs, the row action menus. These
 *     are where "a second label saying the same thing" hides, because no route
 *     points at them.
 *
 * Usage (with the app already running):
 *
 *   pnpm ui:shots -- --base http://localhost:3100 --admin-user admin --admin-pass <local-password>
 *
 * It logs in through the real login API, seeds a handful of rows (one provider
 * of each kind, one account key) so edit dialogs and non-empty tables can be
 * shot, then writes `<out>/<name>-<width>.png` plus `problems.txt` with the page
 * errors, failed requests and horizontal overflows it saw.
 *
 * Chrome comes from `pnpm exec playwright install chromium`; nothing is
 * downloaded here.
 */
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("@playwright/test");

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const BASE = (arg("base", "http://localhost:3100")).replace(/\/+$/, "");
const OUT = path.resolve(arg("out", "artifacts/ui"));
const ADMIN_USER = arg("admin-user", process.env.RELAY_ADMIN_USERNAME ?? "admin");
const ADMIN_PASS = arg("admin-pass", process.env.UI_ADMIN_PASS ?? "UiAudit-2026!");
const USER_USER = arg("user-user", "uiuser");
const USER_PASS = arg("user-pass", process.env.UI_USER_PASS ?? "UiAudit-2026!");
const ONLY = arg("only", "");

/** Whole pages, and who may open them. */
const ROUTES = [
  ["public-home", "/", null],
  ["public-login", "/login", null],
  ["public-docs", "/docs", null],
  ["public-docs-basics", "/docs/start", null],
  ["public-license", "/license", null],
  ["admin-overview", "/admin", "admin"],
  ["admin-users", "/admin/accounts/users", "admin"],
  ["admin-keys", "/admin/accounts/keys", "admin"],
  ["admin-groups", "/admin/accounts/groups", "admin"],
  ["admin-providers", "/admin/providers", "admin"],
  ["admin-media-providers", "/admin/providers/media", "admin"],
  ["admin-search", "/admin/providers/search", "admin"],
  ["admin-model-notes", "/admin/model-notes", "admin"],
  ["admin-announcements", "/admin/announcements", "admin"],
  ["admin-settings", "/admin/settings", "admin"],
  ["admin-usage", "/admin/usage", "admin"],
  ["admin-docs", "/admin/docs", "admin"],
  ["admin-docs-provider", "/admin/docs/providers", "admin"],
  ["admin-plans", "/admin/providers/plans", "admin"],
  ["admin-other-providers", "/admin/providers/other", "admin"],
  // Plan usage is a scope of the usage page, not a route of its own; shoot it
  // there so the second ledger stays in the visual sweep.
  ["admin-usage-plan", "/admin/usage?billing=plan", "admin"],
  // Keys and usage are real dashboard routes now, so capture each independently.
  ["user-dashboard", "/dashboard", "user"],
  ["user-keys", "/dashboard/keys", "user"],
  ["user-usage", "/dashboard/usage", "user"],
  ["user-models", "/dashboard/models", "user"],
  ["user-announcements", "/dashboard/announcements", "user"],
  ["user-settings", "/dashboard/settings", "user"],
  ["user-docs", "/dashboard/docs", "user"],
  ["user-plans", "/dashboard/plans", "user"],

  ["user-assistant", "/dashboard/assistant", "user"],
  ["user-models-media", "/dashboard/models", "user"],
  ["user-models-other", "/dashboard/models", "user"],
];

/** Sub-surfaces: drawers, dialogs and menus opened from a page. */
const SCENES = [
  ["assistant-settings", "/dashboard/assistant", "user", clickSelector('button[title="助手设置"]')],
  ["assistant-settings-2", "/dashboard/assistant", "user", openAssistantSettings(700)],
  ["assistant-settings-3", "/dashboard/assistant", "user", openAssistantSettings(1500)],
  ["assistant-settings-4", "/dashboard/assistant", "user", openAssistantSettings(2400)],
  ["assistant-settings-hint", "/dashboard/assistant", "user", openAssistantHint],
  ["assistant-settings-search-key", "/dashboard/assistant", "user", async (page) => {
    await clickSelector('button[title="助手设置"]')(page);
    const dialog = page.getByRole("dialog").last();
    const searchGroup = dialog.getByRole("button", { name: /网页搜索/ }).first();
    if ((await searchGroup.getAttribute("aria-expanded")) !== "true") {
      await searchGroup.click();
    }
    const select = dialog.locator("select").filter({ has: page.locator('option[value="serviceKey"]') });
    await select.scrollIntoViewIfNeeded();
    const serviceKeyOption = dialog.locator('option[value="serviceKey"]');
    // A local deployment may not expose a public URL; the own-service option
    // still exercises the search-key field without faking server state.
    const mode = (await serviceKeyOption.isDisabled()) ? "other" : "serviceKey";
    await select.selectOption(mode);
    await page.waitForTimeout(400);
  }],
  ["assistant-history", "/dashboard/assistant", "user", clickButton(/历史对话/)],
  ["sidebar-panel", "/dashboard", "admin", openSidebarPanel],
  ["nav-palette", "/dashboard", "admin", openNavPalette],
  ["dashboard-create-key", "/dashboard/keys", "user", clickButton(/新建接口密钥/)],
  // Every row's ⋮ names its row now ("操作：<label>"), so the scene has to say
  // which row it means — /^操作$/ would match the assistant's row first.
  ["dashboard-key-menu", "/dashboard/keys", "user", clickButton(/^操作：UI 审计密钥$/)],
  ["admin-create-user", "/admin/accounts/users", "admin", clickButton(/新建用户/)],
  ["admin-create-group", "/admin/accounts/groups", "admin", clickButton(/新建分组/)],
  ["admin-group-edit", "/admin/accounts/groups", "admin", clickTitle("编辑分组")],
  ["admin-user-menu", "/admin/accounts/users", "admin", clickButton(/^操作：uiuser$/)],
  ["admin-create-provider", "/admin/providers", "admin", clickButton(/添加服务商/)],
  ["admin-create-media", "/admin/providers/media", "admin", clickButton(/添加服务商/)],
  ["admin-create-search", "/admin/providers/search", "admin", clickButton(/添加服务商/)],
  ["admin-create-other", "/admin/providers/other", "admin", clickButton(/添加服务商/)],
  ["admin-other-edit", "/admin/providers/other", "admin", selectProviderThenTitle("编辑")],
  ["admin-create-key", "/admin/accounts/keys", "admin", clickButton(/新建接口密钥/)],
  ["admin-create-announcement", "/admin/announcements", "admin", clickButton(/发布公告/)],
  ["admin-announcement-menu", "/admin/announcements", "admin", clickTitle("编辑")],
  ["admin-key-menu", "/admin/accounts/keys", "admin", openFirstKeyMenu],
  ["admin-allocation", "/admin/accounts/users", "admin", clickButton(/^配置$/)],
  ["models-media-tab", "/dashboard/models", "user", clickTab("媒体")],
  ["models-search-tab", "/dashboard/models", "admin", clickTab("搜索")],
  ["models-gateway-params", "/dashboard/models", "user", clickButton("请求参数")],
  ["models-other-provider", "/dashboard/models", "user", chooseOtherConfiguration],
  ["models-media-other", "/dashboard/models", "user", async (page) => {
    await clickTab("媒体")(page);
    await chooseOtherConfiguration(page);
  }],
  ["models-search-options", "/dashboard/models", "admin", async (page) => {
    await clickTab("搜索")(page);
    await chooseOtherConfiguration(page);
    await page.getByText("可选参数", { exact: true }).first().click();
  }],
  ["models-search-other", "/dashboard/models", "admin", async (page) => {
    await clickTab("搜索")(page);
    await chooseOtherConfiguration(page);
  }],
  ["admin-provider-edit", "/admin/providers", "admin", selectProviderThenTitle("编辑")],
  ["admin-provider-switch", "/admin/providers/media", "admin", selectSecondProvider],
  ["admin-media-edit", "/admin/providers/media", "admin", selectProviderThenTitle("编辑")],
  ["admin-search-edit", "/admin/providers/search", "admin", selectProviderThenTitle("编辑")],
  ["admin-model-expand", "/admin/model-notes", "admin", expandFirstModelRow],
  ["admin-key-rename", "/admin/accounts/keys", "admin", renameFirstKey],
  ["user-key-edit", "/dashboard/keys", "user", openMenuThen(/^操作：UI 审计密钥$/, /编辑/)],
  // Plans: a create form, a row editor and the quota probe on the admin side;
  // the account's own plan card, its create-key dialog and its row menu.
  ["admin-create-plan", "/admin/providers/plans", "admin", clickButton(/添加服务商/)],
  ["admin-plan-edit", "/admin/providers/plans", "admin", selectProviderThenTitle("编辑")],
  ["admin-plan-probe", "/admin/providers/plans", "admin", selectProviderThenTitle("查询额度")],
  ["dashboard-plan-create-key", "/dashboard/plans", "user", clickButton(/^创建密钥$/)],
  ["dashboard-plan-key-menu", "/dashboard/plans", "user", clickButton(/^操作：UI 审计套餐密钥$/)],
];

const VIEWPORTS = [
  ["desktop", { width: 1440, height: 900 }],
  ["mobile", { width: 390, height: 844 }],
  ["small", { width: 320, height: 568 }],
];

function clickButton(name) {
  return async (page) => {
    await page.getByRole("button", { name }).first().click();
  };
}

function clickSelector(selector) {
  return async (page) => {
    await page.locator(selector).first().click();
  };
}

/** A row action button that names itself with a title attribute. */
function clickTitle(title) {
  return async (page) => {
    await page.locator(`button[title="${title}"]`).first().click();
  };
}

/** Open a row's ⋯ menu, then one of its items. */
function openMenuThen(menuName, itemName) {
  return async (page) => {
    await page.getByRole("button", { name: menuName }).first().click();
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: itemName }).first().click();
  };
}
async function openSidebarPanel(page) {
  // The sidebar is gone: the worktop bar's 更多 opens the grouped directory.
  // Click it explicitly and assert the directory actually appeared.
  const more = page.getByRole("button", { name: /^(更多|More)$/ }).first();
  await more.click();
  await page.waitForTimeout(400);
  const heading = page.getByText(/^(全部目的地|All destinations)$/).first();
  if (!(await heading.isVisible())) {
    throw new Error("更多 directory did not open");
  }
}

async function selectSecondProvider(page) {
  // The workspace directory is a listbox; pick the second option and confirm
  // the detail panel follows the selection (no cross-data). Two seeds are
  // required, so a missing second row is a failure, not a silent skip.
  const options = page.locator('[role="listbox"] [role="option"]');
  const count = await options.count();
  if (count < 2) throw new Error("admin-provider-switch needs two seeded providers");
  const second = options.nth(1);
  const name = (await second.innerText()).trim();
  await second.click();
  await page.waitForTimeout(300);
  // The page title is an h2 too (PageHeader); assert the detail name hook.
  const heading = page.locator("#provider-detail-name");
  const shown = (await heading.innerText()).trim();
  if (!shown.includes(name.split("\n")[0])) {
    throw new Error("detail did not follow selection: " + shown + " != " + name);
  }
}

/** On phones the detail is hidden until a list row is chosen; select first. */
function selectProviderThenTitle(title) {
  return async (page) => {
    const vp = page.viewportSize();
    const options = page.locator('[role="listbox"] [role="option"]');
    if (vp && vp.width < 768 && (await options.count()) > 0) {
      await options.first().click();
      await page.waitForTimeout(200);
    }
    await page.locator(`button[title="${title}"]`).first().click();
  };
}

async function openNavPalette(page) {
  await page.keyboard.press("Control+k");
  await page.waitForTimeout(400);
  const list = page.locator('#nav-palette-list');
  if (!(await list.isVisible())) throw new Error("palette did not open");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(200);
}

async function openFirstKeyGroup(page) {
  await page.locator('button[title="展开或收起这个分组"]').first().click();
  await page.waitForTimeout(250);
}

async function openFirstKeyMenu(page) {
  await openFirstKeyGroup(page);
  await page.getByRole("button", { name: /^操作：/ }).first().click();
}

async function renameFirstKey(page) {
  await openFirstKeyGroup(page);
  await openMenuThen(/^操作：/, /编辑/)(page);
}

async function expandFirstModelRow(page) {
  await page.locator("button[aria-expanded]:has(code)").first().click();
  await page.waitForTimeout(250);
}

/** A settings hint, opened: the content on demand is part of the review too. */
async function openAssistantHint(page) {
  await page.locator('button[title="助手设置"]').first().click();
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "说明" }).first().click();
  await page.waitForTimeout(400);
}
/** A tab on the test page. */
function clickTab(name) {
  return async (page) => {
    await page.getByRole("tab", { name }).first().click();
  };
}

/**
 * The 其他服务商 configuration on the test page.
 *
 * It is the third option of a native select, not a radio: all three testers
 * pick their credential with `Select`, which keeps the mode pickers and the
 * test page in one visual language. Selecting by value rather than by label,
 * because the three tabs word the option differently (配置 labels on text and
 * media, 搜索配置 on search) while all of them store it as "other".
 */
async function chooseOtherConfiguration(page) {
  await page.waitForTimeout(300);
  const select = page.locator("select").filter({ has: page.locator('option[value="other"]') });
  await select.first().scrollIntoViewIfNeeded();
  await select.first().selectOption("other");
  await page.waitForTimeout(300);
}
/** The assistant's settings sheet, scrolled to a section. */
function openAssistantSettings(scrollTop) {
  return async (page) => {
    await page.locator('button[title="助手设置"]').first().click();
    await page.waitForTimeout(1500);
    await page.evaluate((top) => {
      const dialog = document.querySelector('[role="dialog"]');
      const scroller = dialog?.querySelector(".overflow-y-auto") ?? dialog;
      if (scroller) scroller.scrollTop = top;
    }, scrollTop);
  };
}

/**
 * Sign in through the API, not the form.
 *
 * The form is a React component: filling it before hydration submits the native
 * form (`method="post"` to `/login`) and never reaches the handler. The API sets
 * the same session cookie, and the cookie is what the shots need.
 */
async function login(context, username, password) {
  const response = await context.request.post(`${BASE}/api/auth/login`, {
    data: { username, password },
  });
  if (!response.ok()) {
    throw new Error(
      `login ${username}: HTTP ${response.status()}`,
    );
  }
}

/**
 * One account by name, paging until it turns up.
 *
 * The list is cursor-paginated, and the audit account is not necessarily on the
 * first page of a database that has been used for anything else.
 */
async function findUser(request, username) {
  let cursor = "";
  for (let page = 0; page < 20; page++) {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    const response = await request.get(`${BASE}/api/admin/users${query}`);
    if (!response.ok()) return null;
    const body = await response.json().catch(() => null);
    const users = body?.data?.users ?? [];
    const match = users.find((entry) => entry?.username === username);
    if (match) return match;
    cursor = body?.data?.nextCursor ?? "";
    if (!cursor) return null;
  }
  return null;
}

/** Rows worth having on screen: one provider per kind, and one account key. */
async function seed(contexts, problems) {
  /**
   * Idempotent by name.
   *
   * Every run used to POST another "UI 审计服务商", so the model-notes page grew
   * one duplicate row group per screenshot pass and the shots stopped looking
   * like a deployment. Existing rows are reused instead.
   */
  const exists = async (request, listUrl, name) => {
    const response = await request.get(`${BASE}${listUrl}`);
    if (!response.ok()) return false;
    const body = await response.json().catch(() => null);
    const providers = body?.data?.providers ?? body?.data ?? [];
    return Array.isArray(providers) && providers.some((entry) => entry?.name === name);
  };
  const post = async (request, url, data, label) => {
    const response = await request.post(`${BASE}${url}`, { data });
    const body = await response.json().catch(() => null);
    if (![200, 201, 409].includes(response.status()) || body?.ok === false) {
      problems.push(
        `seed ${label}: HTTP ${response.status()} ${JSON.stringify(body?.error ?? body).slice(0, 240)}`,
      );
    }
  };

  if (!(await exists(contexts.admin.request, "/api/admin/providers", "UI 审计服务商"))) {
    await post(contexts.admin.request, "/api/admin/providers", {
      name: "UI 审计服务商",
      kind: "openai",
      baseUrl: "https://api.example.com/v1",
      apiKey: "sk-ui-audit",
      modelMapping: { "ui-model": "ui-model" },
      enabled: true,
    }, "text provider");
  }
  const groups = await contexts.admin.request.get(`${BASE}/api/admin/groups`);
  const groupRows = groups.ok() ? (await groups.json().catch(() => null))?.data?.groups ?? [] : [];
  if (!groupRows.some((entry) => entry?.name === "UI 审计分组")) {
    await post(contexts.admin.request, "/api/admin/groups", {
      name: "UI 审计分组",
      description: "UI 审计分组",
      allowedModels: [],
      allowedSearchProviders: [],
      allowedPlans: [],
    }, "group");
  }
  if (!(await exists(contexts.admin.request, "/api/admin/media-providers", "UI 审计媒体"))) {
    await post(contexts.admin.request, "/api/admin/media-providers", {
      name: "UI 审计媒体",
      baseUrl: "https://api.example.com",
      apiKey: "sk-ui-audit",
      mode: "preset",
      presetId: "openai-image",
    }, "media provider");
  }
  if (!(await exists(contexts.admin.request, "/api/admin/media-providers", "UI 审计媒体二"))) {
    await post(contexts.admin.request, "/api/admin/media-providers", {
      name: "UI 审计媒体二",
      baseUrl: "https://api2.example.com",
      apiKey: "sk-ui-audit-2",
      mode: "preset",
      presetId: "openai-image",
    }, "media provider 2");
  }
  if (!(await exists(contexts.admin.request, "/api/admin/search-providers", "UI 审计搜索"))) {
    await post(contexts.admin.request, "/api/admin/search-providers", {
      name: "UI 审计搜索",
      kind: "searxng",
      baseUrl: "http://127.0.0.1:9",
      apiKey: "",
      creditsPerCall: 1,
      enabled: true,
    }, "search provider");
  }
  const keys = await contexts.user.request.get(`${BASE}/api/me/keys`);
  const keyList = keys.ok() ? (await keys.json().catch(() => null))?.data?.keys ?? [] : [];
  if (!keyList.some((key) => key?.label === "UI 审计密钥")) {
    await post(contexts.user.request, "/api/me/keys", { label: "UI 审计密钥" }, "account key");
  }

  /**
   * A plan, granted to the audit account, with one key minted from it.
   *
   * Both plan pages and the plan card only have a body once a row exists; an
   * empty state photographs nothing a populated table could break. The upstream
   * points at a closed port so the quota probe fails at once — the point of the
   * scene is the probe's error state, not a fifteen-second wait on the real
   * vendor.
   */
  const planName = "UI 审计套餐";
  const listPlans = async () => {
    const response = await contexts.admin.request.get(`${BASE}/api/admin/plans`);
    return response.ok() ? (await response.json().catch(() => null))?.data?.plans ?? [] : [];
  };
  const providerResponse = await contexts.admin.request.get(`${BASE}/api/admin/providers`);
  const providerRows = providerResponse.ok()
    ? (await providerResponse.json().catch(() => null))?.data?.providers ?? []
    : [];
  const auditProvider = providerRows.find((entry) => entry?.name === "UI 审计服务商");
  const otherName = "UI 审计其它服务";
  if (auditProvider?.id && !(await listPlans()).some((entry) => entry?.name === otherName)) {
    await post(contexts.admin.request, "/api/admin/plans", {
      name: otherName,
      kind: "local",
      localModel: "ui-other-model",
      localType: "general",
      pool: [{ providerId: auditProvider.id, model: "ui-model", weight: 1 }],
    }, "other provider");
  }
  let plan = (await listPlans()).find((entry) => entry?.name === planName);
  if (!plan) {
    await post(contexts.admin.request, "/api/admin/plans", {
      name: planName,
      baseUrl: "http://127.0.0.1:9",
      apiKey: "sk-ui-audit-plan",
      probePath: "/v1/quota",
    }, "plan");
    plan = (await listPlans()).find((entry) => entry?.name === planName);
  }
  if (!plan?.id) {
    problems.push("seed: no plan row, so the plan pages were shot empty");
  } else {
    const user = await findUser(contexts.admin.request, USER_USER);
    if (!user) {
      problems.push(`seed: user ${USER_USER} not found, so the plan was not granted`);
    } else if (!(user.allowedPlans ?? []).includes(plan.id)) {
      const granted = await contexts.admin.request.patch(`${BASE}/api/admin/users/${user.id}`, {
        data: { allowedPlans: [...(user.allowedPlans ?? []), plan.id] },
      });
      if (!granted.ok()) {
        problems.push(
          `seed plan grant: HTTP ${granted.status()} ${(await granted.text()).slice(0, 200)}`,
        );
      }
    }
    const planKeys = await contexts.user.request.get(`${BASE}/api/me/plans/${plan.id}/keys`);
    const planKeyList = planKeys.ok() ? (await planKeys.json().catch(() => null))?.data?.keys ?? [] : [];
    if (!planKeyList.some((key) => key?.label === "UI 审计套餐密钥")) {
      await post(
        contexts.user.request,
        `/api/me/plans/${plan.id}/keys`,
        { label: "UI 审计套餐密钥" },
        "plan key",
      );
    }
  }

  /**
   * One live notice with a pinned sibling.
   *
   * The strip, the centre and the docs block only exist when there is a row, so
   * a pass without them photographs three empty states and calls it a review.
   * Two rows also give the banner its "还有 1 条" link and the admin table a
   * pinned badge.
   */
  const notices = await contexts.admin.request.get(`${BASE}/api/admin/announcements`);
  const noticeList = notices.ok() ? (await notices.json().catch(() => null))?.data?.announcements ?? [] : [];
  const hasNotice = (title) => noticeList.some((entry) => entry?.title === title);
  if (!hasNotice("UI 审计公告：计划维护")) {
    await post(contexts.admin.request, "/api/admin/announcements", {
      title: "UI 审计公告：计划维护",
      body: "本周日 02:00–04:00 进行例行维护，期间接口短暂不可用。\n\n维护完成后无需任何操作。",
      level: "warning",
      pinned: true,
      enabled: true,
    }, "announcement (pinned)");
  }
  if (!hasNotice("UI 审计公告：新模型上线")) {
    await post(contexts.admin.request, "/api/admin/announcements", {
      title: "UI 审计公告：新模型上线",
      body: "已接入 `claude-opus-5-5`，可在模型测试页试用。",
      level: "success",
      enabled: true,
    }, "announcement (live)");
  }

  /**
   * The id of a notice that is on screen, so its detail page can be shot.
   *
   * A route table of literals cannot carry this: the id is generated by the
   * seed. Read back after seeding rather than taken from the POST response,
   * because on a second run the row already exists and nothing is posted —
   * which is exactly the run most likely to be repeated.
   */
  const current = await contexts.admin.request.get(`${BASE}/api/admin/announcements`);
  const rows = current.ok() ? (await current.json().catch(() => null))?.data?.announcements ?? [] : [];
  const seeded = rows.find((entry) => entry?.title === "UI 审计公告：计划维护") ?? rows[0];
  return seeded?.id ?? null;
}

async function shoot(page, file, problems, name) {
  const consoleErrors = [];
  const failed = [];
  page.on("pageerror", (error) => consoleErrors.push(String(error)));
  page.on("requestfailed", (request) =>
    failed.push(`${request.url()} ${request.failure()?.errorText ?? ""}`),
  );
  await page.waitForTimeout(600);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  // Document overflow alone misses table-internal clipping: a cell or nav label
  // can be cut while the page itself fits. Report any labelled control whose
  // content is wider than its box (ellipsis / vertical-break symptoms).
  const clipped = await page.evaluate(() => {
    // Only report REAL visible clipping. Ancestors that are visually hidden
    // (the phone thead uses a 1px clip rect) must not count, and icon-only
    // controls are judged by whether the icon itself overflows, not by empty
    // text metrics. No cell text is emitted, so secrets never reach the log.
    const clippedAncestor = (el) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.display === "none" || cs.visibility === "hidden") return true;
        const rect = cs.clip || "";
        if (rect.replace(/\s/g, "") === "rect(0px,0px,0px,0px)") return true;
        if (cs.position === "absolute" && cs.width === "1px" && cs.height === "1px" && cs.overflow === "hidden") return true;
      }
      return false;
    };
    const out = [];
    for (const el of document.querySelectorAll("td, th, button, a, summary")) {
      if (clippedAncestor(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const tag = el.tagName.toLowerCase();
      const hasText = (el.textContent || "").trim().length > 0;
      if (hasText) {
        if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) out.push(tag + " text");
      } else {
        const icon = el.querySelector("svg, img");
        if (!icon) continue;
        const box = icon.getBoundingClientRect();
        const host = el.getBoundingClientRect();
        if (box.width > host.width + 1 || box.right > host.right + 1 || box.left < host.left - 1) {
          out.push(tag + " icon");
        }
      }
    }
    return out.slice(0, 12);
  });
  await page.screenshot({ path: file, fullPage: true });
  if (overflow > 1) problems.push(`${name}: horizontal overflow ${overflow}px`);
  for (const c of clipped) problems.push(`${name}: clipped label ${c}`);
  for (const error of consoleErrors) problems.push(`${name}: page error ${error.slice(0, 200)}`);
  for (const request of failed.slice(0, 5)) {
    problems.push(`${name}: request failed ${request.slice(0, 200)}`);
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const problems = [];
  let shots = 0;

  const makeContext = async (viewport, auth) => {
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: 1,
      locale: "zh-CN",
      colorScheme: "light",
    });
    if (auth === "admin") await login(context, ADMIN_USER, ADMIN_PASS);
    if (auth === "user") await login(context, USER_USER, USER_PASS);
    return context;
  };

  // Accounts and rows first: the create dialogs and edit menus only exist once
  // there is something to act on.
  const seedContexts = {
    admin: await makeContext({ width: 1440, height: 900 }, "admin"),
    user: await makeContext({ width: 1440, height: 900 }, null),
  };
  const created = await seedContexts.admin.request.post(`${BASE}/api/admin/users`, {
    data: { username: USER_USER, password: USER_PASS, role: "user" },
  });
  if (![200, 201, 409].includes(created.status())) {
    problems.push(`seed user: HTTP ${created.status()} ${(await created.text()).slice(0, 200)}`);
  }
  await login(seedContexts.user, USER_USER, USER_PASS);
  const noticeId = await seed(seedContexts, problems);
  await seedContexts.admin.close();
  await seedContexts.user.close();

  /**
   * Routes that depend on what the seed created.
   *
   * The notice detail page needs a real id, so it is appended to the literal
   * table rather than guessed. Skipped (with a note) when the seed produced no
   * notice, rather than shooting a 404 and calling the pass clean.
   */
  const routes = [...ROUTES];
  if (noticeId) {
    routes.push(["user-announcement-detail", `/dashboard/announcements/${noticeId}`, "user"]);
  } else {
    problems.push("seed: no announcement id, so the detail page was not shot");
  }

  for (const [widthName, viewport] of VIEWPORTS) {
    const contexts = {};
    for (const auth of [null, "admin", "user"]) {
      contexts[auth ?? "public"] = await makeContext(viewport, auth);
    }

    for (const [name, route, auth] of routes) {
      if (ONLY && !name.includes(ONLY)) continue;
      const page = await contexts[auth ?? "public"].newPage();
      try {
        const response = await page.goto(`${BASE}${route}`, { waitUntil: "networkidle", timeout: 30000 });
        if ((response?.status() ?? 0) >= 400) {
          problems.push(`${name}/${widthName}: HTTP ${response.status()} at ${route}`);
        }
        // Park the pointer: a stray hover would open an (i) tooltip over the
        // page it is documenting.
        await page.mouse.move(2, 2);
        await shoot(page, path.join(OUT, `${name}-${widthName}.png`), problems, `${name}/${widthName}`);
        shots++;
      } catch (error) {
        problems.push(`${name}/${widthName}: ${String(error).slice(0, 300)}`);
      } finally {
        await page.close();
      }
    }

    for (const [name, route, auth, open] of SCENES) {
      if (ONLY && !name.includes(ONLY)) continue;
      const page = await contexts[auth].newPage();
      try {
        await page.goto(`${BASE}${route}`, { waitUntil: "networkidle", timeout: 30000 });
        await open(page);
        // The hint scene exists to show the popup; every other scene parks the
        // pointer so a stray hover does not open one over the screenshot.
        if (!name.includes("hint")) await page.mouse.move(2, 2);
        await shoot(page, path.join(OUT, `${name}-${widthName}.png`), problems, `${name}/${widthName}`);
        shots++;
      } catch (error) {
        problems.push(`${name}/${widthName}: ${String(error).slice(0, 300)}`);
      } finally {
        await page.close();
      }
    }

    for (const context of Object.values(contexts)) await context.close();
  }

  await browser.close();
  fs.writeFileSync(path.join(OUT, "problems.txt"), problems.length ? problems.join("\n") + "\n" : "");
  console.log(`shots: ${shots} → ${OUT}`);
  if (problems.length) {
    console.log(`problems: ${problems.length} (see ${path.join(OUT, "problems.txt")})`);
    for (const problem of problems.slice(0, 20)) console.log("  " + problem);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
