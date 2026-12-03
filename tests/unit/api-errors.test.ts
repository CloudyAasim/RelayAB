/**
 * tests/unit/api-errors.test.ts
 *
 * The API returns English `error.message` strings. Rendering those directly
 * put English text inside an otherwise Chinese UI, so forms resolve the
 * machine-readable `error.code` through the active locale instead.
 */
import { describe, it, expect } from "vitest";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { DICTS, translate } from "@/lib/i18n/dict";

const zh = (key: string) => translate("zh-CN", key);
const en = (key: string) => translate("en", key);

/**
 * The codes whose only route to the screen is `CODE_TO_KEY`, so nothing else in
 * the suite would notice if a key went missing.
 *
 * A literal `t("apiError.x")` call is covered by `i18n-usage.test.ts`, but these
 * are looked up through the map at runtime — the dictionaries are still the
 * source of truth, and the assertions below are what pins them.
 *
 * `zhText` is checked exactly, not merely as "not the key": `translate` falls
 * back to the English dictionary for a key the Chinese block is missing, so a
 * loose assertion would pass on a half-finished pair. `key` is checked for
 * presence in both blocks as the structural form of the same claim.
 */
const MAPPED_ONLY_IN_CODE: Array<{
  code: string;
  key: string;
  zhText: string;
  enText: string;
}> = [
  {
    code: "api_key_required",
    key: "apiError.apiKeyRequired",
    zhText: "新建服务商需要先填入 API 密钥，助手不会替你保管它。",
    enText:
      "Creating a provider needs an API key filled in first — the assistant will not store it for you.",
  },
  {
    code: "unexpected_api_key",
    key: "apiError.unexpectedApiKey",
    zhText: "这条变更不涉及密钥。",
    enText: "This change does not involve an API key.",
  },
  {
    code: "already_resolved",
    key: "apiError.alreadyResolved",
    zhText: "这条变更已经处理过了。",
    enText: "That change has already been handled.",
  },
  {
    code: "not_created",
    key: "apiError.notCreated",
    zhText: "还没有创建助手凭据。",
    enText: "No assistant credential has been created yet.",
  },
  {
    code: "plan_not_found",
    key: "apiError.planNotFound",
    zhText: "找不到这个套餐。",
    enText: "That plan was not found.",
  },
  {
    code: "plan_not_allowed",
    key: "apiError.planNotAllowed",
    zhText: "这个套餐没有授权给你的账号。",
    enText: "That plan is not granted to your account.",
  },
];

describe("apiErrorMessage", () => {
  it("maps known codes to Chinese messages", () => {
    expect(apiErrorMessage(zh, "wrong_current_password")).toBe(
      "当前密码不正确，请重新输入。",
    );
    expect(apiErrorMessage(zh, "max_keys_reached")).toContain("活跃密钥上限");
    expect(apiErrorMessage(zh, "forbidden")).toBe("你没有权限执行此操作。");
  });

  it("maps known codes to English messages", () => {
    expect(apiErrorMessage(en, "wrong_current_password")).toBe(
      "The current password is incorrect. Please re-enter it.",
    );
    expect(apiErrorMessage(en, "user_disabled")).toContain("Failed");
  });

  it("falls back to the server message for unknown codes", () => {
    const serverText = "Some brand new failure";
    expect(apiErrorMessage(zh, "totally_new_code", serverText)).toBe(serverText);
  });

  it("falls back to a generic message when there is neither code nor message", () => {
    expect(apiErrorMessage(zh, undefined, undefined)).toBe(zh("common.failed"));
    expect(apiErrorMessage(en, undefined, undefined)).toBe(en("common.failed"));
  });

  it("never returns a raw i18n key", () => {
    // A code that maps to a key we forgot to define must not leak "apiError.x".
    const out = apiErrorMessage(zh, "not_found", "server fallback");
    expect(out).not.toMatch(/^apiError\./);
    expect(out).not.toMatch(/^settings\./);
  });

  it("maps the assistant change-request codes, and the per-plan key pair", () => {
    // Each of these was reaching the screen as the server's own prose — English
    // inside the Chinese UI, and one of them without even a sentence, since
    // `not_created` is what the credential store reads off a 409.
    for (const { code, zhText } of MAPPED_ONLY_IN_CODE) {
      expect(apiErrorMessage(zh, code), code).toBe(zhText);
    }
  });

  it("maps them in English too, rather than falling back", () => {
    for (const { code, enText } of MAPPED_ONLY_IN_CODE) {
      expect(apiErrorMessage(en, code), code).toBe(enText);
    }
  });

  it("defines both dictionaries for every code that is only reached via the map", () => {
    for (const { key } of MAPPED_ONLY_IN_CODE) {
      expect(key in DICTS["zh-CN"], `zh-CN is missing ${key}`).toBe(true);
      expect(key in DICTS.en, `en is missing ${key}`).toBe(true);
    }
  });

  it("still prefers the server's message for a code the map does not carry", () => {
    // The six above are fixed sentences with nothing to lose. A code the server
    // interpolated a value into must not be mapped, so the message survives —
    // this is the guard against widening the map without that distinction.
    expect(apiErrorMessage(zh, "unknown_search_service", "未知的搜索服务：brave")).toBe(
      "未知的搜索服务：brave",
    );
  });
});
