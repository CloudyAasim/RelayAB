/**
 * tests/unit/ui-density.test.ts
 *
 * How much room a thing takes, against how much it has to say.
 *
 * The complaint this file answers is not "the colours are wrong" — it is that
 * a screen has parts that are mostly empty and parts that hold far too much,
 * and that the second kind pushes the first kind off a small screen.
 *
 * Four rules, each one a defect that was actually shipped:
 *
 *   1. **A card's content does not draw a second border.** A row inside a card
 *      that carries its own border is a box in a box, and it reads as one more
 *      surface where there was one.
 *   2. **A card is the same height on every visit.** Its size comes from the
 *      rows it reserves, not from how much data happens to exist, and two cards
 *      side by side share one height — otherwise the shorter one leaves a pane
 *      of blank page under it that reads as a rendering fault.
 *   3. **The drawer is closed without JavaScript.** `isMobile` is decided in an
 *      effect, so the first paint — and any page with no script at all — drew
 *      the panel `fixed` and untransformed, straight over the content.
 *   4. **A table that is too wide for a phone drops its quiet columns.** Seven
 *      columns on a 375px screen is a row of crumbs and a sideways scroll.
 *   5. **A column header starts where the column starts.** 「操作」 was
 *      right-aligned, so the word hung over the trailing 「···」 while the
 *      button that does the work sat at the far left of the same cell.
 *   6. **A key's secret never leaves the server.** `ApiKey` crosses the RSC
 *      boundary, so every field on it is serialised into the flight payload
 *      inside the HTML — a masked prefix included.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { DICTS } from "@/lib/i18n/dict";

const ROOT = process.cwd();
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), "utf-8");

/** Every `.tsx` file under a directory, recursively. */
function filesIn(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...filesIn(full));
    else if (entry.endsWith(".tsx")) out.push(full);
  }
  return out;
}

const APP_FILES = filesIn(join(ROOT, "src", "app"));

describe("a card's content does not draw a second border", () => {
  it("the overview's figures are a plain grid", () => {
    // They were three bordered boxes in a row: a border inside the card's own
    // border, one line of text in 42 pixels, and the name pinned to the far
    // left of the card with the figure pinned to the far right.
    const overview = read("src", "app", "(admin)", "admin", "page.tsx");
    expect(overview).not.toContain("rounded-md border border-border");
    expect(overview).toContain("function Figure(");
    // Two up on a phone, three from `sm`, six across from `lg`. The card now
    // owns the full width, so six is a third wider per figure than the four
    // tiles had, and the column count is the breakpoint's — never the data's.
    expect(overview).toMatch(/grid grid-cols-2[^"]*sm:grid-cols-3[^"]*lg:grid-cols-6/);
  });
});

describe("a panel is the same height whatever data it holds", () => {
  it("the overview's two tables share one card", () => {
    const overview = read("src", "app", "(admin)", "admin", "page.tsx");
    // Stacked full width, each table was a band of empty card on both sides of
    // every short row and the two of them read as one block of recent activity
    // split by a border. One card, two panes from `xl`, and both panes reserve
    // the same five rows so neither leaves a pane of blank card.
    expect(overview.match(/<Card className="mt-6">/g)?.length).toBe(1);
    expect(overview).toContain("xl:grid-cols-2");
    expect(overview).toContain("xl:divide-x");
    // Pairing them at `lg` was not width: two 460px panes wrap their headers.
    expect(overview).not.toContain("lg:grid-cols-2\"");
    expect(overview).not.toContain("items-stretch");
    expect(overview).not.toContain("flex h-full flex-col");
    expect(overview).not.toContain("mt-auto");
    for (const slots of ["RECENT_USERS", "RECENT_REQUESTS"]) {
      expect(overview).toContain(`const ${slots} = `);
      expect(overview).toContain(`Array.from({ length: ${slots} }`);
    }
    // A reserved row matches a filled row at both breakpoints, so the card's
    // height is the constant row count and nothing else.
    expect(overview).toContain('const ROW = "h-12 sm:h-[52px]";');
  });
});

describe("the drawer is closed without JavaScript", () => {
  const sidebar = read("src", "components", "layouts", "sidebar", "Sidebar.tsx");
  const header = read("src", "components", "layouts", "AppHeader.tsx");

  it("the closed state is the default, and the open drawer is the exception", () => {
    // `isMobile` is decided in an effect. The server's markup and the first
    // paint both have it `false`, and a `fixed` panel with no transform sits on
    // top of the page — a 240px slab of navigation over the content, on every
    // load, until the script arrives. With no script it never goes away.
    expect(sidebar).toContain(
      'open ? "translate-x-0" : "translate-x-[calc(-100%_-_0.5rem)]"',
    );
    // The transform is not behind an `isMobile` branch any more.
    expect(sidebar).not.toMatch(/isMobile\s*\n\s*\?\s*open/);
  });

  it("and the way back into the navigation is there before the script runs", () => {
    // The bar is `lg:hidden`, so it only exists below 1024px — exactly where
    // the sidebar is a drawer. Asking `isMobile` as well was redundant, and
    // it cost the button on the first paint: a phone had a header with no way
    // into the navigation at all.
    expect(header).not.toContain("{isMobile && (");
    expect(header).toContain('onClick={() => setOpen(!open)}');
  });
});

describe("a table too wide for a phone drops its quiet columns", () => {
  /**
   * Every table header in the app, and how many columns it has.
   *
   * The rule is about the widest ones only: below six columns a row is still
   * a row. Above it, something has to give, and the something is the column
   * nobody came to read.
   */
  function tableHeads(): { file: string; columns: number; hidden: number }[] {
    const out: { file: string; columns: number; hidden: number }[] = [];
    for (const file of APP_FILES) {
      const source = readFileSync(file, "utf-8");
      for (const match of source.matchAll(/<THead>([\s\S]*?)<\/THead>/g)) {
        const head = match[1];
        out.push({
          file: file.replace(ROOT, ""),
          columns: (head.match(/<TH\b/g) ?? []).length,
          hidden: (head.match(/hidden\b/g) ?? []).length,
        });
      }
    }
    return out;
  }

  it("every table over six columns hides at least one of them on a small screen", () => {
    const wide = tableHeads().filter((t) => t.columns > 6);
    // Something to check — otherwise the rule below is vacuous.
    expect(wide.length, "no table wide enough to need the rule").toBeGreaterThan(0);
    const offenders = wide.filter((t) => t.hidden === 0).map((t) => `${t.file}: ${t.columns} columns`);
    expect(
      offenders,
      "a table this wide needs a column that steps aside on a phone:\n" + offenders.join("\n"),
    ).toEqual([]);
  });

  it("the admin overview's two panes are three and four columns, all visible", () => {
    const overview = read("src", "app", "(admin)", "admin", "page.tsx");
    // Five columns once: a token count sat beside the credits, and the pair did
    // not fit a half-width pane. The token count left with the fifth column;
    // four fit, so no column has to step aside — and every header keeps its
    // `whitespace-nowrap`, because a header that can wrap is a header row twice
    // as tall as it needs to be.
    expect(overview).not.toMatch(/hidden (?:sm|lg|xl):table-cell/);
    const heads = [...overview.matchAll(/<THead>([\s\S]*?)<\/THead>/g)].map(
      (m) => (m[1].match(/<TH\b/g) ?? []).length,
    );
    // Users: username, role, created. Requests: time, model, credits, billing.
    // Frozen, so a fifth column has to be argued for against this line.
    expect(heads).toEqual([3, 4]);
  });

  it("and so do the admin keys table and the providers table", () => {
    const keys = read("src", "app", "(admin)", "admin", "keys", "page.tsx");
    expect(keys).toContain('className="hidden xl:table-cell"');
    expect(keys).toContain('className="hidden lg:table-cell"');

    const providers = read("src", "app", "(admin)", "admin", "providers", "page.tsx");
    expect(providers).toContain('className="hidden lg:table-cell"');
  });

  it("and the search providers table waits for a genuinely wide window", () => {
    // Nine columns. At 1280px they did not fit, and the browser squeezed the
    // headers until 「优先级」 was three characters stacked vertically and
    // 「每次调用积分」 was five — a header row 120 pixels tall with vertical
    // words in it. The endpoint and the priority now wait for 2xl.
    //
    // The class lists grew a `whitespace-nowrap` for the same reason as the
    // overview table, but the breakpoint did not move.
    const search = read("src", "app", "(admin)", "admin", "search", "page.tsx");
    expect(search).toContain('className="hidden whitespace-nowrap 2xl:table-cell"');
  });
});

/**
 * A cell that gets squeezed does not get narrower — it gets taller.
 *
 * The recent-requests table was the worst case of it. On a narrow window the
 * browser gave each column whatever was left over, and what was left over for
 * the billing-mode column was about fifty pixels. Chinese breaks between any
 * two characters, so 「按上游用量」 rendered as four glyphs stacked one under
 * the other — a pill that had become a column of text — and the header above
 * it broke the same way as 「计费方」/「式」. The model column broke
 * 「MiniMax-M3.1-Flash」 into 「MiniMax-」/「M3.1-」/「Flash」, which is not a
 * model name any more but three fragments of one.
 *
 * So a badge is one line and an identifier is one token: both say so, and the
 * columns keep the width their contents need instead of taking it from their
 * neighbours.
 */
describe("a squeezed cell keeps its shape", () => {
  it("a badge is one line, whatever room the column has", () => {
    const badge = read("src", "components", "ui", "Badge.tsx");
    // The class list itself, not the file: the component's note explains the
    // rule in prose and says the same word, and a guard that reads prose
    // passes on a badge that still wraps.
    expect(badge).toMatch(/cn\(\s*"[^"]*\bwhitespace-nowrap\b[^"]*"/);
  });

  it("and the recent-requests table keeps its identifiers whole", () => {
    // Every value in this table is one thing, not a sentence: a timestamp, an
    // account, a model name, two numbers, a cache figure, a badge. A cell that
    // can wrap cuts one of them in half — 「admin（管理员）」 became
    // 「admin（管理」/「员）」, 「MiniMax-M3.1-Flash」 became three fragments,
    // and 「按上游用量」 became a column of stacked glyphs.
    //
    // The page has two tables, so the one under test is picked by the key it
    // holds rather than by being the first one on the page.
    const overview = read("src", "app", "(admin)", "admin", "page.tsx");
    const tables = [...overview.matchAll(/<Table bare>([\s\S]*?)<\/Table>/g)].map((m) => m[1]);
    const table = tables.find((t) => t.includes("admin.overview.recentUsageModel")) ?? "";
    expect(table, "the recent-requests table is gone").not.toBe("");

    // `<TH\b` would also match `<THead>`, which is a section and not a cell.
    const cells = [
      ...(table.match(/<TH(?:\s[^>]*)?>/g) ?? []),
      ...(table.match(/<TD(?:\s[^>]*)?>/g) ?? []),
    ];
    expect(cells.length, "the recent-requests table has no cells").toBeGreaterThan(0);
    for (const cell of cells) {
      expect(cell, `a cell that can wrap: ${cell}`).toContain("whitespace-nowrap");
    }
  });

  it("and the model column does not promise a mapping the table never shows", () => {
    // The header was 「模型名称与映射」 — the docs page's section title, borrowed.
    // The catalog really does show a mapping, because a catalog is where a
    // name and the upstream name it is sent as belong side by side. A usage
    // row does not: `model` is documented as the client-visible name the usage
    // row shows, and the upstream name is what the rate table keys on. So the
    // header promised a second thing the column never said — and being four
    // characters wider than the data it sat over, it was also the widest
    // thing in that column on a narrow screen.
    const overview = read("src", "app", "(admin)", "admin", "page.tsx");
    expect(overview).not.toContain('t("docs.models.title")');
    expect(overview).toContain('t("admin.overview.recentUsageModel")');
  });

  it("and its headers are one word each", () => {
    // 「总词元用量」 broke into 「总词元用」/「量」, and 「总积分用量」 into
    // 「总积分用」/「量」. The figures above the panes keep the 「总」, because
    // across a whole deployment the total is the point. Here a row is one
    // request, so its tokens are already that request's total — the header
    // said it twice, and the token column itself is gone: the pane is wide
    // enough for four columns, not five.
    const overview = read("src", "app", "(admin)", "admin", "page.tsx");
    expect(overview).toContain('t("admin.overview.recentUsageCredits")');
    expect(overview).toContain('t("admin.overview.billingMode")');
    expect(overview).not.toContain('t("admin.overview.recentUsageTokens")');
  });
});

describe("the stat tile is as tall as its two lines", () => {
  const card = read("src", "components", "ui", "Card.tsx");

  it("the label and the icon share one line", () => {
    // Aligned to the top, the label sat at the top edge of a 32px icon with
    // 16 pixels of nothing under it, and the tile read as taller than the
    // lines it held.
    expect(card).toContain('className="flex items-center justify-between gap-2"');
  });

  it("and the gaps between the two lines are the tight ones", () => {
    expect(card).toContain('className="mt-1 text-xl font-semibold');
    expect(card).toContain("sm:mt-2 sm:text-2xl");
    expect(card).not.toContain("sm:mt-3");
  });

  it("and it is a label and a number — nothing else", () => {
    // It used to take a `hint` and a `trend`, and every page that used them
    // paid for a line of small text under a number the number already
    // answered: 「8」 with 「8 已启用密钥」 under it, while the page said the
    // same thing again in the panel below.
    //
    // A tile that needs a caption to explain itself is a card that wants two
    // fields, not a caption.
    expect(card).not.toMatch(/\bhint\??:/);
    expect(card).not.toMatch(/\btrend\??:/);
    expect(card).not.toContain("trendClass");
  });
});

/**
 * Let the layout say it.
 *
 * A caption under a title, a second line under a number, a note that repeats
 * the column beside it — each one is a sentence the reader has to read to
 * learn nothing the screen had not already shown. The rule is narrow on
 * purpose: a line stays when it says something the layout cannot show (why a
 * value is what it is, what happens if you touch it, what a badge means).
 */
describe("the phone layout is two up, not one", () => {
  it("the overview's six figures stand two to a row", () => {
    // One column below `sm` meant the tiles stood in a stack on a phone —
    // 84 pixels each, 384 of them, and the page's real content started
    // below the fold.
    const overview = read("src", "app", "(admin)", "admin", "page.tsx");
    expect(overview).toMatch(/grid grid-cols-2[^"]*lg:grid-cols-6/);
  });

  it("the dashboard no longer spends a row on lifetime tiles", () => {
    // The balance band already answers "how much is left"; the two lifetime
    // tiles above the key list only repeated spend, so they were removed.
    const dashboard = read("src", "app", "(user)", "dashboard", "page.tsx");
    expect(dashboard).not.toContain("StatCard");
    expect(dashboard).not.toContain("dashboard.stat.tokensUsed");
    expect(dashboard).not.toContain("dashboard.stat.creditsUsed");
  });

  it("and the tile drops its icon on a narrow screen", () => {
    // A tile two-up on a phone is 160 pixels wide. A 28-pixel chip beside
    // the label is a fifth of the row spent on decoration, and it is what
    // made the label's own line 28 pixels tall instead of 16.
    const card = read("src", "components", "ui", "Card.tsx");
    expect(card).toMatch(/hidden h-7 w-7[^\n]*sm:flex/);
  });
});

describe("the layout says it, so the page does not", () => {
  /** The pages whose content names itself — the tiles, the cards, the table. */
  const SELF_NAMING_PAGES: string[][] = [
    ["src", "app", "(admin)", "admin", "page.tsx"],
    ["src", "app", "(admin)", "admin", "users", "page.tsx"],
    ["src", "app", "(admin)", "admin", "settings", "page.tsx"],
    ["src", "app", "(admin)", "admin", "search", "page.tsx"],
    ["src", "app", "(user)", "dashboard", "page.tsx"],
    ["src", "app", "(user)", "dashboard", "settings", "page.tsx"],
  ];

  for (const parts of SELF_NAMING_PAGES) {
    it(`${parts.join("/")} carries no description under its title`, () => {
      const source = read(...parts);
      expect(
        source,
        "the layout already names this page's content — the sentence under the " +
          "title says it a second time",
      ).not.toContain("SectionPageLayout.Description");
    });
  }

  it("an action menu does not describe itself as a menu of actions", () => {
    // The modal's body is a list of buttons. A description reading 「操作」
    // above it tells the reader nothing the buttons do not.
    for (const parts of [
      ["src", "app", "(admin)", "admin", "users", "UserActions.tsx"],
      ["src", "app", "(admin)", "admin", "keys", "KeyActions.tsx"],
      ["src", "app", "(user)", "dashboard", "UserKeyActions.tsx"],
    ]) {
      const source = read(...parts);
      expect(source, `${parts.join("/")} describes its menu of actions`).not.toContain(
        'description={t("common.actions")}',
      );
    }
  });

  it("a form does not describe itself with its own field labels", () => {
    // The 「新建用户」 modal said 「用户名」 above a field labelled 「用户名」,
    // and the password card said 「先输入当前密码，然后输入两次新密码」 above
    // three fields that say exactly that.
    const createUser = read("src", "app", "(admin)", "admin", "users", "CreateUserButton.tsx");
    expect(createUser).not.toContain('description={t("admin.users.create.username")}');

    const login = read("src", "app", "(auth)", "login", "page.tsx");
    expect(login).not.toContain("login.signInDesc");

    const settings = read("src", "app", "(user)", "dashboard", "settings", "page.tsx");
    expect(settings).not.toContain("settings.assistantCredential.desc");
    expect(settings).not.toContain("settings.password.desc");
  });

  it("and a card does not repeat what the field below it says", () => {
    // The 「用户额度配置」 card said the pool belongs to the account and every
    // key draws from it — and the 「积分池总量」 field underneath said the same
    // thing, a card's worth apart.
    const users = read("src", "app", "(admin)", "admin", "users", "page.tsx");
    expect(users).not.toContain("admin.users.allocation.desc");
  });

  it("and a page says its description once", () => {
    // The media providers page rendered 「新增或调整服务商只需改这里…」 twice:
    // once as the page's description and once as a paragraph under it, the
    // same sentence a line apart.
    const pages = filesIn(join(ROOT, "src", "app")).filter((f) => f.endsWith("page.tsx"));
    const offenders: string[] = [];
    for (const file of pages) {
      const source = readFileSync(file, "utf-8");
      const match = /<SectionPageLayout\.Description>\s*\{t\("([^"]+)"\)\}/.exec(source);
      if (!match) continue;
      const key = match[1];
      const uses = source.split(`"${key}"`).length - 1;
      if (uses > 1) offenders.push(`${file.replace(ROOT, "")}: ${key} × ${uses}`);
    }
    expect(
      offenders,
      "a description rendered more than once on the same page:\n" + offenders.join("\n"),
    ).toEqual([]);
  });

  it("and the dictionary has no key left over for the sentences that went", () => {
    // A removed sentence whose key stayed is a trap: the next page that
    // reaches for it gets text nobody remembers approving.
    const dict = read("src", "lib", "i18n", "dict.ts");
    for (const key of [
      "dashboard.subtitle",
      "admin.overview.description",
      "admin.overview.recentUsageEmpty",
      "admin.users.description",
      "admin.searchProviders.summary",
      "admin.settings.description",
      "settings.subtitle",
      "dashboard.apiKeys.description",
      "admin.stat.tokensHint",
      "admin.overview.usage",
      "admin.overview.usageCache",
      "admin.overview.usageTokenSplit",
      "admin.overview.usageImages",
      "admin.overview.recentUsageTokens",
      "admin.stat.apiKeys",
      "admin.stat.credits",
      "login.signInDesc",
      "settings.assistantCredential.desc",
      "settings.password.desc",
      "admin.users.allocation.desc",
      "assistant.emptyState",
      "assistant.historyDesc",
      "assistant.settings.drawerTitle",
      "assistant.settings.drawerDesc",
      "assistant.credential.perTurnDesc",
      "assistant.composerHint",
    ]) {
      expect(dict, `"${key}" is no longer used by anything`).not.toContain(`"${key}":`);
    }
  });
});

/**
 * The assistant screen, which is the one a person looks at every day.
 *
 * Six sentences were said twice on it, and every one of them was the *second*
 * copy that had to go — the first one was the one next to the thing it was
 * about.
 */
describe("the assistant screen says a thing once", () => {
  const CHAT = read("src", "app", "(user)", "dashboard", "assistant", "AssistantChat.tsx");
  const ARTIFACTS = read(
    "src",
    "app",
    "(user)",
    "dashboard",
    "assistant",
    "MediaArtifacts.tsx",
  );

  it("the empty state does not prose what the four suggestions already say", () => {
    // 「问我这个中转站有什么、怎么用、怎么调，也能直接生成图片」 is the four
    // suggestion buttons, said in prose: which models this gateway serves, how
    // to call a text model, what to do when a call fails, and a picture to
    // draw. A sentence above a list that already says it is a sentence the
    // reader reads twice.
    expect(CHAT).not.toContain("assistant.emptyState");
  });

  it("the history drawer does not describe a list of conversations", () => {
    // The drawer is a 「+ 新对话」 button and a list of rows you can click.
    // 「选择一次对话继续，或新建一个」 describes both of them.
    expect(CHAT).not.toContain("assistant.historyDesc");
  });

  it("the settings drawer does not say 「助手设置」 twice", () => {
    // The drawer's title is 「助手设置」, and the section header under it said
    // the same four characters twenty lines further down — with a sentence
    // about the changes being stored under that.
    expect(CHAT).not.toContain("assistant.settings.drawerTitle");
    expect(CHAT).not.toContain("assistant.settings.drawerDesc");
    // The description now only says what the drawer configures. "Changes are
    // saved" was a sentence about the form itself, not about the assistant,
    // so it was cut: a save button that works is not worth a line of copy.
    expect(DICTS["zh-CN"]["assistant.settings.desc"]).not.toContain("存下来了");
  });

  it("the per-turn key section does not repeat the field's own hint", () => {
    // The section said 「只对下一次请求有效，不会保存…」 and the field's hint
    // underneath said the same sentence. The hint is the one next to the field
    // it is about.
    expect(CHAT).not.toContain("assistant.credential.perTurnDesc");
  });

  it("the tool card does not say 「查看工具输出」 next to 「展开」", () => {
    // The summary line read 「web_search  查看工具输出  展开」 — the label and
    // the affordance saying the same thing in the same line. The tool's name
    // is the better name when there is one; the label is what names the card
    // when there is not.
    expect(ARTIFACTS).not.toMatch(/\{label\}/);
  });

  it("and the unconfigured banner points at the button, not at a place that is not there", () => {
    // It said 「请在下方填入你自己的 API 地址、密钥和模型名」 — and there are no
    // fields below: the settings are in the drawer, and the banner has a
    // 「去设置」 button right beside it. A sentence that sends the reader to
    // the wrong place, next to a button that opens the right one.
    expect(DICTS["zh-CN"]["assistant.notConfigured"]).not.toContain("下方");
    expect(DICTS["en"]["assistant.notConfigured"]).not.toContain("below");
    // The button is what says where to go.
    expect(CHAT).toContain("assistant.openSettings");
  });

  it("and the tool card's two states are words, not Chinese characters", () => {
    // 「展开」 and 「收起」 were typed into the file, so the English interface
    // showed them on a card that was otherwise in English. The reasoning
    // block next to it already took its two labels as props for that reason.
    expect(ARTIFACTS).not.toContain("展开");
    expect(ARTIFACTS).not.toContain("收起");
    expect(ARTIFACTS).toContain("expandLabel");
    expect(ARTIFACTS).toContain("collapseLabel");
  });
});

/**
 * The assistant's settings form, which is a drawer full of fields and the
 * paragraphs under them.
 *
 * Three sentences were said twice there, and each time the second copy was the
 * one further from the thing it was about.
 */
describe("the assistant's settings form says a thing once", () => {
  const PANEL = read(
    "src",
    "app",
    "(user)",
    "dashboard",
    "assistant",
    "AssistantSettingsPanel.tsx",
  );

  it("the deployment's search status does not repeat the toggle hint below it", () => {
    // The status line rendered a sentence in both states, and the available
    // state only said what the enabled toggle already said: 「这个部署可以使用
    // 网页搜索」 next to a checkbox that is on. It is gone; the unavailable
    // state keeps its sentence because that one explains why.
    expect(PANEL).not.toContain("assistant.settings.webSearch.available");
    expect(PANEL).toContain("assistant.settings.webSearch.unavailable");
    // …and the hint next to the checkbox still says where the toggle lives.
    expect(DICTS["zh-CN"]["assistant.settings.webSearch.defaultHint"]).toContain("输入框旁边");
  });

  it("the deployment's search hint does not repeat the credential notice", () => {
    // The credential sentence was in the hint *and* in the notice that appears
    // when the credential is off — which is exactly the moment the reader
    // needs it. The notice owns it.
    expect(
      DICTS["zh-CN"]["assistant.settings.searchService.sourceDeploymentHint"],
    ).not.toContain("用我的账号身份");
    expect(DICTS["en"]["assistant.settings.searchService.sourceDeploymentHint"]).not.toMatch(
      /account identity/i,
    );
    expect(DICTS["zh-CN"]["assistant.settings.searchService.needsCredential"]).toContain(
      "用我的账号身份",
    );
  });

  it("the service hint does not repeat the line that says which one is in effect", () => {
    // The hint used to end with 「有多个而不选，助手就不联网搜索，会让你来选」 —
    // and the line right below it says which service is in effect, which is
    // the same fact said better.
    expect(
      DICTS["zh-CN"]["assistant.settings.searchService.whichServiceHint"],
    ).not.toContain("不选");
    expect(DICTS["en"]["assistant.settings.searchService.whichServiceHint"]).not.toMatch(
      /unpicked|nothing picked/i,
    );
  });
});

describe("secondary labels and descriptions that the layout already says", () => {
  const usersPage = read("src", "app", "(admin)", "admin", "users", "page.tsx");
  const keysPage = read("src", "app", "(admin)", "admin", "keys", "page.tsx");
  const homePage = read("src", "app", "(user)", "dashboard", "page.tsx");
  const settingsPage = read("src", "app", "(admin)", "admin", "settings", "page.tsx");
  const mediaPage = read("src", "app", "(admin)", "admin", "media-providers", "page.tsx");
  const modelsPage = read("src", "app", "(user)", "dashboard", "models", "page.tsx");
  const allocation = read("src", "app", "(user)", "dashboard", "AllocationSummary.tsx");
  const editor = read("src", "app", "(admin)", "admin", "users", "UserConfig.tsx");

  it("an empty state does not tell the reader to click the button beside it", () => {
    // 「点击右上角「新建用户」创建第一个用户。」 under a card whose own action
    // is that button (and whose page header has a second copy of it).
    for (const [name, key] of [
      ["users", "admin.users.empty.description"],
      ["keys", "admin.keys.empty.description"],
      ["the account's keys", "dashboard.apiKeys.empty.description"],
      ["recent activity", "dashboard.recentActivity.empty.description"],
    ] as const) {
      expect(DICTS["zh-CN"][key], `${name} empty description should be gone`).toBeUndefined();
    }
  });

  it("the pages that lost theirs do not render a description slot", () => {
    expect(settingsPage).not.toContain("admin.settings.publicUrlDescription");
    expect(mediaPage).not.toContain("admin.mediaProviders.description");
    expect(modelsPage).not.toContain("dashboard.models.description");
  });

  it("policy rows do not repeat 「管理员分配」 under the value", () => {
    // The value already says what was allocated; the hint only said who did it.
    expect(allocation).not.toContain("perKeyQuotaHint");
    expect(allocation).not.toContain("modelWhitelistHint");
    expect(allocation).not.toContain("activeKeysHintCapped");
    // 「允许全部模型」 explains itself; a paragraph under it said the same.
    expect(editor).not.toContain("allModelsHint");
  });

  it("the settings page no longer prints the environment-variable precedence badge", () => {
    // The badge was removed on request; the URL field still falls back to the
    // environment variable when the database has no value.
    expect(settingsPage).not.toContain("环境变量优先");
    const zh = DICTS["zh-CN"];
    expect(zh["admin.settings.envOverride"]).toBeUndefined();
    expect(zh["admin.settings.envConfigured"]).toBeUndefined();
    const form = read("src", "app", "(admin)", "admin", "settings", "SettingsForm.tsx");
    expect(form).not.toContain("envConfigured");
    expect(form).not.toContain("envOverride");
  });
});

describe("the rendered screens do not repeat their own primary action", () => {
  const pages = [
    ["users", ["src", "app", "(admin)", "admin", "users", "page.tsx"]],
    ["providers", ["src", "app", "(admin)", "admin", "providers", "page.tsx"]],
    ["media providers", ["src", "app", "(admin)", "admin", "media-providers", "page.tsx"]],
    ["search", ["src", "app", "(admin)", "admin", "search", "page.tsx"]],
    ["the account dashboard", ["src", "app", "(user)", "dashboard", "page.tsx"]],
  ] as const;

  for (const [name, parts] of pages) {
    it(`${name}: the empty card does not repeat the header's button`, () => {
      // The button is in the page header. A second copy inside the empty card
      // is the same primary action twice on one screen.
      const source = read(...(parts as unknown as string[]));
      const empty = /<EmptyState[\s\S]{0,400}?\/>/.exec(source)?.[0] ?? "";
      expect(empty, `${name} empty state should have no action`).not.toContain("action={");
    });
  }

  it("the overview's billing note is a tooltip, not a paragraph above the table", () => {
    const overview = read("src", "app", "(admin)", "admin", "page.tsx");
    expect(overview).not.toContain('description={t("admin.overview.recentUsageDesc")}');
    expect(overview).toContain('title={t("admin.overview.recentUsageDesc")}');
    expect(overview).not.toContain("recentUsageEmptyDescription");
  });

  it("the usage page no longer explains itself above the controls", () => {
    // The paragraph said three things the screen already says: the range label
    // names the window, the picker carries the zone, and the plan ledger's own
    // sentence is still there. Its two keys went with it, so a stale `t()` call
    // could not put the bare key back on screen.
    const page = read("src", "app", "(admin)", "admin", "usage", "page.tsx");
    expect(page).not.toContain('t("usage.description")');
    expect(page).not.toContain('t("usage.tzNote"');
    for (const locale of ["zh-CN", "en"] as const) {
      expect(DICTS[locale], `${locale} usage.description should be gone`).not.toHaveProperty(
        "usage.description",
      );
      expect(DICTS[locale], `${locale} usage.tzNote should be gone`).not.toHaveProperty(
        "usage.tzNote",
      );
    }
  });

  it("the usage controls are four labelled rows, not stacked bands", () => {
    // One decision per row — scope, range, metric, breakdown — so every strip
    // starts on the same left edge and no row can wrap into ragged widths of
    // its own. Three unlabelled bands with rules between them read as screens.
    const page = read("src", "app", "(admin)", "admin", "usage", "page.tsx");
    expect(page).toContain('className="flex w-full min-w-0 flex-1 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-2"');
    for (const component of [
      "UsageScopePicker",
      "UsageRangePicker",
      "UsageViewTabs",
    ] as const) {
      expect(page, `${component} should be one of the rows`).toContain(`<${component}`);
    }
    // Two tabs rows: which quantity, and how it is broken down.
    expect(page.split("<UsageViewTabs").length - 1, "two tabs rows").toBe(2);
    expect(page).toContain("<UsageFilterReset");
    // No leftovers of the old single strip.
    expect(page).not.toContain("border-t border-border pt-2.5");
    expect(page).not.toContain("gap-x-6");
  });

  it("the usage page is three named blocks: overview, filters, results", () => {
    // The screen used to run the account's standing figures, the pickers and
    // the filtered charts together, so the figures above the controls read as
    // though they moved with the pickers. Three section headings draw the
    // line that was missing.
    const page = read("src", "app", "(admin)", "admin", "usage", "page.tsx");
    for (const key of [
      "usage.section.overview",
      "usage.section.filters",
      "usage.section.results",
    ] as const) {
      expect(page, `${key} heading should be rendered`).toContain(`t("${key}")`);
      for (const locale of ["zh-CN", "en"] as const) {
        expect(DICTS[locale], `${locale} ${key} should exist`).toHaveProperty(key);
      }
    }
    // One rhythm for the whole page, like the dashboard: the blocks no longer
    // carry their own mt/mb margins.
    expect(page).toContain('className="space-y-3"');
    expect(page).not.toContain("mb-4");
    expect(page).not.toContain("mt-4 sm:mt-6");
  });

  it("the dashboard's usage card uses the same four rows", () => {
    const dashboard = read("src", "app", "(user)", "dashboard", "page.tsx");
    expect(dashboard).toContain('className="flex w-full min-w-0 flex-1 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-2"');
    expect(dashboard).toContain("<UsageFilterReset");
    expect(dashboard).toContain("<UsageRangePicker");
    expect(dashboard.split("<UsageViewTabs").length - 1, "two tabs rows").toBe(2);
    expect(dashboard).not.toContain("gap-x-6");
    // The chart is a sibling of the controls inside the same card, so the card
    // keeps `space-y-2.5` and the rows are a wrapper — not the card itself.
    expect(dashboard).toContain('className="space-y-2 p-2.5 sm:p-3"');
  });

  it("the removed paragraphs have no dictionary entry left behind", () => {
    const removed = [
      "admin.groups.description",
      "admin.groups.default.title",
      "admin.groups.default.hint",
      "admin.groups.default.none",
      "admin.keys.description",
    ] as const;
    for (const locale of ["zh-CN", "en"] as const) {
      for (const key of removed) {
        expect(DICTS[locale], `${locale} ${key} should be gone`).not.toHaveProperty(key);
      }
    }
  });

  it("the groups list marks the default with a star, and the star clears it", () => {
    const list = read("src", "app", "(admin)", "admin", "groups", "GroupsList.tsx");
    expect(list).toContain('t("admin.groups.setDefault")');
    expect(list).toContain('t("admin.groups.unsetDefault")');
    // One button, both directions: pressing the mark on the default clears it,
    // the same gesture the search-provider screen uses.
    expect(list).toContain("groupId: group.id === defaultGroupId ? null : group.id");
    // The old screen had a separate card for the default group; the star is
    // the whole control now.
    expect(list).not.toContain("admin.groups.default.title");

    for (const locale of ["zh-CN", "en"] as const) {
      expect(DICTS[locale], `${locale} setDefault should exist`).toHaveProperty(
        "admin.groups.setDefault",
      );
      expect(DICTS[locale], `${locale} unsetDefault should exist`).toHaveProperty(
        "admin.groups.unsetDefault",
      );
    }
  });

  it("the keys table names the key, and prints no masked secret", () => {
    const keys = read("src", "app", "(admin)", "admin", "keys", "page.tsx");
    expect(keys).not.toContain("keyPrefix");
    expect(keys).not.toContain("maskApiKey");
    expect(keys).toContain("assistantKeyLabel");
  });

  it("no page reads a key's prefix or hash out of the row", () => {
    // The masked prefix left the cell, but the whole row still crossed the RSC
    // boundary, so `"keyPrefix":"sk-relay-…"` sat in the flight payload inside
    // the HTML. The fix belongs in the row's type, not in the rendering: a
    // field the browser should never see must not exist on what the server
    // returns. These three screens are the ones that show a key list to a
    // person; if they read neither field, neither can reach the payload.
    const screens = [
      ["src", "app", "(user)", "dashboard", "page.tsx"],
      ["src", "app", "(user)", "dashboard", "plans", "PlanCard.tsx"],
      ["src", "app", "(admin)", "admin", "keys", "page.tsx"],
    ] as const;
    for (const parts of screens) {
      const where = parts.join("/");
      const source = read(...parts);
      expect(source, `${where} should not touch keyPrefix`).not.toContain("keyPrefix");
      expect(source, `${where} should not touch keyHash`).not.toContain("keyHash");
      expect(source, `${where} should not print a key's plaintext shape`).not.toContain(
        "sk-relay-",
      );
    }
  });

  it("the 操作 header starts where the column starts", () => {
    // 「操作」 hung over the trailing 「···」 because the header was `text-right`
    // and the cells `justify-end`, while the button that does the work sat at
    // the far left of the same cell. A header is a word, not a figure: it goes
    // on the column's left edge, above the first button.
    const headersOnTheRight: string[] = [];
    const cellsPushedToTheRight: string[] = [];

    for (const file of APP_FILES) {
      const where = relative(ROOT, file);
      readFileSync(file, "utf-8")
        .split("\n")
        .forEach((line, i) => {
          const at = `${where}:${i + 1}`;
          if (line.includes('t("common.actions")') && line.includes("text-right")) {
            headersOnTheRight.push(at);
          }
          // `justify-end` mid-row is only right in a figure column, which says
          // so with `text-right` on the cell. The action row is not one.
          if (line.includes("items-center justify-end")) {
            cellsPushedToTheRight.push(at);
          }
        });
    }

    expect(headersOnTheRight).toEqual([]);
    expect(cellsPushedToTheRight).toEqual([]);

    // The plans table used to end in two figures — keys and owners — and they
    // were the positive control here. Both columns were removed from the
    // provider configuration table, so the control becomes a regression guard:
    // neither the columns nor their right-aligned header may come back.
    const plans = read("src", "app", "(admin)", "admin", "plans", "page.tsx");
    expect(plans).not.toContain('t("admin.plans.keys")');
    expect(plans).not.toContain('t("admin.plans.owners")');
    expect(plans).not.toContain("text-right");
  });

  it("the table has no per-row tone and no first-column gutter", () => {
    const table = read("src", "components", "ui", "Table.tsx");
    expect(table).not.toContain("tone");
    expect(table).not.toContain("TR_TONE_BAR");
    // The left gutter was a 3px bar that repeated what the first cell already
    // said, and at rest it was a vertical line beside every table.
    expect(table).not.toContain("absolute inset-y-0 left-0");
  });

  it("the key status module answers the status question only", () => {
    const status = read("src", "lib", "keys", "status.ts");
    expect(status).not.toContain("keyStatusTone");
    expect(status).toContain("export function keyStatus");
  });

  it("the web-search card shows its subset note only when there is search usage", () => {
    const card = read("src", "components", "usage", "UsageWebSearchCard.tsx");
    expect(card).toContain("summary.requests > 0 &&");
  });

  it("the credential switch is named for screen readers, not as a fourth label", () => {
    const panel = read("src", "lib", "assistant", "CredentialPanel.tsx");
    expect(panel).toContain('className="sr-only">{t("assistant.credential.which")}');
  });

  it("the assistant's model pill is absent when there is no model to name", () => {
    const chat = read("src", "app", "(user)", "dashboard", "assistant", "AssistantChat.tsx");
    expect(chat).toMatch(/config\.model && \(/);
  });

  it("the licence compatibility card has a title, and the sentence stays under the table", () => {
    const licence = read("src", "app", "license", "page.tsx");
    expect(licence).toContain('t("license.compat.title")');
    expect(DICTS["zh-CN"]["license.compat.title"]).toBe("许可证兼容性");
  });
});
/**
 * Sub-surfaces: the dialogs, drawers and menus reached from a page.
 *
 * The pages were clean while the create-provider dialog still opened with a
 * paragraph about the form's own fields and marked the selected mode three
 * different ways. These guards are the result of opening each one in a browser
 * (`scripts/ui-screenshots.cjs`, the `SCENES` list).
 */
describe("the dialogs and drawers follow the same rule", () => {
  const modeSwitch = read("src", "app", "(admin)", "admin", "providers", "ProviderModeSwitch.tsx");
  const routes = read("src", "app", "(admin)", "admin", "providers", "ProviderSurfaceRoutes.tsx");
  const mediaForm = read("src", "app", "(admin)", "admin", "media-providers", "MediaProviderForm.tsx");
  const searchForm = read("src", "app", "(admin)", "admin", "search", "SearchProviderForm.tsx");
  const keyButton = read("src", "app", "(user)", "dashboard", "CreateKeyButton.tsx");
  const panel = read("src", "app", "(user)", "dashboard", "assistant", "AssistantSettingsPanel.tsx");
  const shots = read("scripts", "ui-screenshots.cjs");

  it("the provider dialog does not explain the three modes above them", () => {
    // 「两套各自都是完整配置，不用两个模式拼在一起填……」 said nothing the three
    // cards do not: each names itself and its cost.
    expect(modeSwitch).not.toContain("admin.textSpec.modeHint");
    expect(DICTS["zh-CN"]["admin.textSpec.modeHint"]).toBeUndefined();
  });

  it("the selected mode is shown once, by the card itself", () => {
    // Radio dot + highlighted border + a 「当前」 badge was three copies.
    expect(modeSwitch).not.toContain('t("admin.textSpec.mode.current")');
    expect(DICTS["zh-CN"]["admin.textSpec.mode.current"]).toBeUndefined();
  });

  it("the route selects do not restate their own three options", () => {
    expect(routes).not.toContain("admin.providers.routes.hint");
    expect(DICTS["zh-CN"]["admin.providers.routes.hint"]).toBeUndefined();
  });

  it("a create dialog does not talk about keeping the stored key", () => {
    // 「留空以保持不变」 only means something when editing.
    expect(mediaForm).toContain("editing");
    expect(searchForm).toContain("editing");
    // …and the search dialog's description no longer lists the fields below it.
    expect(DICTS["zh-CN"]).not.toHaveProperty("admin.searchProviders.formDesc");
      expect(searchForm).not.toContain("admin.searchProviders.formDesc");
  });

  it("the rename dialog does not use its own name as the field label", () => {
    // Title 「重命名密钥」 and the input label under it said the same thing.
    const keyActions = read("src", "app", "(admin)", "admin", "keys", "KeyActions.tsx");
    expect(keyActions).not.toContain('label={t("admin.keys.rename.title")}');
    expect(keyActions).toContain('label={t("admin.keys.create.label")}');
  });

  it("the key dialog's expiry hint is part of the label, not a line under it", () => {
    expect(keyButton).not.toContain('hint={t("dashboard.createKey.expiresAtHint")}');
    expect(keyButton).toContain("dashboard.createKey.expiresAtHint");
  });

  it("the assistant settings drawer does not label the selected pill as current", () => {
    // The pill is selected; 「当前生效：用我的账号身份」 beside it was the same fact.
    expect(panel).not.toContain("wayActiveAccount");
    expect(panel).not.toContain("wayActiveKey");
    expect(DICTS["zh-CN"]["assistant.settings.wayActiveAccount"]).toBeUndefined();
  });

  it("the assistant's long explanations are one sentence each", () => {
    const zh = DICTS["zh-CN"];
    expect(zh["assistant.settings.reasoningUnknown"]).not.toContain("OpenAI 兼容接口的常见写法");
    expect(zh["assistant.settings.thinkingModeHint"]).not.toContain("按厂商文档确认后再选");
    expect(zh["assistant.settings.refreshHint"]).not.toContain("思考等级不在这里填");
    expect(zh["assistant.settings.searchService.whichServiceHint"]).toContain("服务坏了会直接报错");
  });

  it("the screenshot script keeps covering the sub-surfaces", () => {
    // A future refactor that drops the scene list would make the dialogs
    // invisible to this review again.
    for (const scene of [
      "assistant-settings",
      "assistant-history",
      "dashboard-create-key",
      "admin-create-user",
      "admin-create-provider",
      "admin-create-media",
      "admin-create-search",
      "admin-allocation",
    ]) {
      expect(shots, `${scene} scene should stay`).toContain(scene);
    }
  });
});
/**
 * Explanations on demand, not on screen.
 *
 * The assistant's settings drawer had grown six paragraphs of grey text, and a
 * 384px drawer of sentences is the opposite of a layout that speaks. Those
 * paragraphs now live in an (i) badge beside the label they explain.
 */
describe("explanations are behind a badge, not printed under the field", () => {
  const PANEL = read("src", "app", "(user)", "dashboard", "assistant", "AssistantSettingsPanel.tsx");
  const MODEL_FORM = read("src", "app", "(admin)", "admin", "model-notes", "ModelConfigForm.tsx");
  const USAGE_CARD = read("src", "components", "usage", "UsageWebSearchCard.tsx");
  const HINT = read("src", "components", "ui", "InfoHint.tsx");

  it("the hint is a tooltip, so it cannot close the sheet it lives in", () => {
    // A popover portals outside the dialog's DOM; Radix Dialog reads a pointer
    // there as "outside" and closes the sheet. The tooltip is exempt.
    expect(HINT).toContain("Tooltip");
    expect(HINT).not.toContain("Popover");
    expect(HINT).toContain("aria-label");
  });

  it("hovering keeps it open, and moving into the tooltip does not close it", () => {
    // The bug: 16px icon, tooltip above it — moving towards the text left the
    // icon and it vanished. So: pointer events (not mouse only), a grace
    // period, and the same handlers on the content.
    expect(HINT).toContain("onPointerEnter");
    expect(HINT).toContain("onPointerLeave");
    expect(HINT).toContain("CLOSE_GRACE_MS");
    expect(HINT).not.toContain("onMouseLeave");
    expect(HINT).toMatch(/<TooltipContent[\s\S]{0,400}onPointerEnter/);
    // Radix's own close bookkeeping must not win over the pointer.
    expect(HINT).toMatch(/!pinned\.current && !hovering\.current/);
  });

  it("a click pins it (there is no hover on a touch screen)", () => {
    // An earlier edit turned the click handler into a comment; this pins it.
    expect(HINT).toMatch(/onClick=\{\(\) => \{\s*pinned\.current = true;\s*setOpen\(true\);/);
    expect(HINT).toContain("pointerdown");
  });

  it("the assistant's long explanations are badges next to their labels", () => {
    for (const key of [
      "assistant.settings.thinkingModeHint",
      "assistant.settings.modelParamsHint",
      "assistant.settings.refreshHint",
      "assistant.settings.searchService.whichServiceHint",
    ]) {
      expect(PANEL, `${key} should be passed to a hint`).toContain(`InfoHint text={t("${key}")}`);
    }
    // This one shares the badge with the "vendor published nothing" note.
    expect(PANEL).toMatch(/InfoHint[\s\S]{0,400}assistant\.settings\.reasoningDefaultIsNotOff/);
    // …and the paragraphs they used to be are gone.
    expect(PANEL).not.toMatch(/<p[^>]*>\s*\{t\("assistant\.settings\.modelParamsHint"\)\}/);
    expect(PANEL).not.toMatch(/<p[^>]*>\s*\{t\("assistant\.settings\.thinkingModeHint"\)\}/);
    expect(PANEL).not.toMatch(/<p[^>]*>\s*\{t\("assistant\.settings\.refreshHint"\)\}/);
  });

  it("a field explanation sits on the label, and the input component supports it", () => {
    const input = read("src", "components", "ui", "Input.tsx");
    expect(input).toContain("labelHint");
    expect(PANEL).toContain('labelHint={t("assistant.settings.searchService.urlHint")}');
    expect(PANEL).toContain('t("assistant.settings.searchService.keyHint")');
    expect(PANEL).toContain('t("assistant.settings.searchService.serviceKeyHint")');
  });

  it("the model notes and the usage card use the same badge", () => {
    expect(MODEL_FORM).toContain('labelHint={t("admin.providers.create.reasoningLevelsHint")}');
    expect(MODEL_FORM).toContain('labelHint={t("admin.providers.models.cacheCostHint")}');
    expect(USAGE_CARD).toContain("InfoHint");
  });
});

/**
 * One row of controls, one set of numbers.
 *
 * The usage filter card used to let each group pick its own metrics: three
 * different gaps between controls, pills 24px tall floating in a 28px box
 * (`p-0.5`), and a 46px custom-range block beside 32px selects because that
 * block padded its contents 12px where the preset tabs beside it padded 2.
 * Controls that each pick their own height read as a mistake in the page, not
 * as a hierarchy.
 *
 * The redesign writes the numbers once, in `UsageFilterControls.tsx`, and every
 * consumer imports them: a box of `1px + 3px + 24px + 3px + 1px = 32px`, a
 * 24px chip inside it, and a 32px control beside it. The rendered side of that
 * contract lives in `usage-filter-controls.test.ts`; what follows is the guard
 * against a component going back to hand-writing its own geometry.
 */
describe("the filter card's geometry lives in one place", () => {
  const CONTROLS = read("src", "components", "usage", "UsageFilterControls.tsx");
  const RANGE = read("src", "components", "usage", "UsageRangePicker.tsx");
  const VIEW = read("src", "components", "usage", "UsageViewTabs.tsx");
  const SCOPE = read("src", "components", "usage", "UsageScopePicker.tsx");

  /** Every class-like token in the source, so `py-1` never reads as `py-1.5`. */
  const tokens = (source: string) => new Set(source.match(/[A-Za-z0-9_:.\/\[\]-]+/g) ?? []);

  it("declares the 32px box and its 24px chip as constants", () => {
    // 1px border + 3px inset + 24px chip + 3px inset + 1px border = 32px. The
    // inset is 3px rather than `p-0.5`'s 2px for exactly that reason.
    expect(CONTROLS).toContain(
      "inline-flex min-h-9 max-w-full flex-wrap items-center gap-0.5 rounded-lg bg-muted p-[3px] sm:min-h-8",
    );
    expect(CONTROLS).toMatch(
      /inline-flex h-7 items-center justify-center whitespace-nowrap rounded-md px-3 text-xs transition-colors sm:h-6 sm:px-2\.5/,
    );
    // Standalone controls sit at the box height, not at chip height; on phones
    // they step up one size so a thumb can hit them.
    expect(CONTROLS).toMatch(/const filterSelect =\s*"h-9 /);
    expect(CONTROLS).toMatch(/const filterButton =\s*"h-9 /);
  });

  it("has every consumer import those constants instead of its own", () => {
    for (const [name, source] of [
      ["range", RANGE],
      ["view", VIEW],
      ["scope", SCOPE],
    ] as const) {
      expect(source, `${name} imports the shared controls`).toContain(
        'from "@/components/usage/UsageFilterControls"',
      );
      expect(source, `${name} uses the labelled row`).toContain("UsageFilterField");
      // The old metrics: a box padded by `p-0.5`, a chip padded by `py-1`, and
      // a gap scale of its own. Any of these creeping back re-opens the bug.
      const found = tokens(source);
      expect(found.has("p-0.5"), `${name} has no p-0.5`).toBe(false);
      expect(found.has("py-1"), `${name} has no py-1`).toBe(false);
      expect(found.has("gap-x-6"), `${name} has no gap-x-6`).toBe(false);
      expect(found.has("dateInputClass"), `${name} has no local date class`).toBe(false);
    }
  });

  it("builds the custom range from the same box and chip constants", () => {
    // The date inputs and the submit button are 24px chips inside the box, so
    // the box no longer grows a band of its own when the range is custom.
    expect(RANGE).toContain("filterDateInput");
    expect(RANGE).toContain("filterBoxButton");
    expect(RANGE).toMatch(/<input[^>]*type="date"[^>]*className=\{filterDateInput\}/);
    expect(RANGE).toContain("p-[3px]");
  });

  it("keeps the entity select and its submit at the 32px control height", () => {
    expect(SCOPE).toContain("filterSelect");
    expect(SCOPE).toContain("filterButton");
  });
});