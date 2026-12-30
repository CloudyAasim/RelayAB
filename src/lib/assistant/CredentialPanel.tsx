"use client";

/**
 * src/lib/assistant/CredentialPanel.tsx
 *
 * The switch, and the choice of which credential the next call uses. Shared by
 * the assistant settings drawer and both testers on the model test page, so
 * they cannot drift apart.
 *
 * What it offers, in order of how likely it is to matter: the account switch
 * first (it is the zero-friction path and it decides whether anything works at
 * all), then the key field for people who would rather hold something they can
 * revoke by deleting it.
 *
 * Deliberately not a "reveal secret" control. There is no secret: the
 * credential's plaintext is never generated, so the only honest thing to offer
 * is create / switch on / switch off / rebuild / remove.
 *
 * State comes from credential-store rather than from here: the page mounts two
 * of these, and creating a credential in one used to leave the other claiming
 * none existed until a full reload.
 */
import { useCallback, useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/Button";
import { useT } from "@/components/i18n/I18nProvider";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { apiErrorMessage } from "@/lib/i18n/api-errors";
import { cn } from "@/lib/utils";
import { useCredentialStore } from "./credential-store";
import type { CredentialAction } from "./credential-store";

export type Mode = "account" | "key";

/**
 * Which mode the panel should show, given what is known so far.
 *
 * Pulled out of the component because the rule is the whole point of the
 * panel and it is a decision, not a rendering detail: it is pure, so it can be
 * tested directly instead of being verified by clicking something in a browser.
 *
 *  - Before the state has loaded, leave the initial choice alone. Guessing here
 *    would flash the wrong thing at someone whose credential is fine.
 *  - The account path being unavailable is not a reason to sit on it. Landing
 *    on a disabled option, with the key field hidden because that option is
 *    selected, is what made the page look like it had no way to run anything.
 *  - But a choice the user actually made is theirs. Correcting it after they
 *    picked would be a worse bug than the one this fixes.
 */
export function reconcileMode(state: {
  loaded: boolean;
  canUseAccount: boolean;
  mode: Mode;
  /** True once the user has picked a mode themselves. */
  userPicked: boolean;
  /** Whether a pasted key is already sitting in the field. */
  hasKey: boolean;
}): Mode {
  const { loaded, canUseAccount, mode, userPicked, hasKey } = state;
  if (!loaded || userPicked) return mode;
  if (!canUseAccount && mode === "account") return "key";
  // A credential that has just been switched on is worth following, but not at
  // the cost of a key someone has already typed.
  if (canUseAccount && mode === "key" && !hasKey) return "account";
  return mode;
}

/**
 * How an option should look. Two states that used to be blended - "chosen" and
 * "chosen but unavailable" - are now separate, because an option that is both
 * reads as broken rather than as unavailable.
 *
 * `unavailable` never carries the selected colours. That is the bug: a dimmed
 * blue border and a dimmed tint on an option that cannot be picked looks like a
 * control that is on and broken.
 */
export function optionAppearance(state: {
  selected: boolean;
  available: boolean;
}): { selected: boolean; unavailable: boolean; className: string } {
  const { selected, available } = state;
  if (selected && available) {
    return {
      selected: true,
      unavailable: false,
      className: "border-primary bg-primary/5 ring-1 ring-primary",
    };
  }
  if (selected && !available) {
    // Shown as "you are here but cannot stay here" — a plain, quiet outline.
    return { selected: true, unavailable: true, className: "border-border bg-muted/40" };
  }
  if (!available) {
    return { selected: false, unavailable: true, className: "border-border opacity-60" };
  }
  return { selected: false, unavailable: false, className: "border-border" };
}

/**
 * The account switch and its lifecycle: create, enable, disable, rebuild,
 * remove.
 *
 * This is an account-level decision - "may the assistant spend my quota on my
 * behalf" - so it belongs with the account's keys: it is what the ⋮ menu of the
 * assistant's own row in the dashboard key list opens, beside rows whose
 * identity and lifetime are managed the same way. It used to sit in the
 * assistant's drawer, where it was buried under a model configuration and
 * looked like a per-conversation option, and then on the settings screen, which
 * had nothing to put it next to.
 */
export function AccountCredentialPanel({
  onChanged,
  plain = false,
}: {
  onChanged?: () => void;
  /** Drop the card border: the caller already draws one (a modal). */
  plain?: boolean;
}) {
  const t = useT();
  const { data: state, loaded, busy, error, mutate } = useCredentialStore();

  const act = useCallback(
    async (action: CredentialAction) => {
      const ok = await mutate(action);
      if (!ok) return;
      /**
       * The panel itself never re-fetches the page. Every change already
       * reaches every mounted panel through the store, so what a refresh adds
       * is only the server-rendered surroundings — on the dashboard, the row's
       * prefix and status badge, which the server draws. Whether that is worth
       * a page render is the caller's call, hence `onChanged` rather than a
       * `router.refresh()` in here: on the settings screen it was pure cost and
       * looked like the site bouncing.
       */
      onChanged?.();
    },
    [mutate, onChanged],
  );

  // The state in words, so it never has to be inferred from a checkbox - and so
  // the difference between "not created" and "created but off" is visible
  // before anyone touches anything.
  const status = !loaded
    ? t("assistant.credential.status.loading")
    : !state.created
      ? t("assistant.credential.status.none")
      : state.enabled
        ? t("assistant.credential.status.on")
        : t("assistant.credential.status.off");

  return (
    // `py-1` when embedded in a modal: the modal body is a scroll container
    // that clips at its top edge, and the switch's focus ring needs a few
    // pixels of room so its outline is never cut off.
    <div className={plain ? "space-y-2 py-1" : "space-y-3"}>
      <div className={plain ? "" : "rounded-lg border border-border p-3"}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="text-sm font-medium text-foreground">{t("assistant.credential.switch")}</p>
              {/* Set apart from the label: "允许助手用我的账号调用 已开启" ran
                  together as one phrase, and the state is the part worth
                  noticing. A pill rather than a recoloured word, so it reads
                  as a status and not as part of the title. */}
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                  state.enabled ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
                }`}
              >
                {status}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">{t("assistant.credential.switchHint")}</p>
          </div>
          <Switch
            aria-label={t("assistant.credential.switch")}
            aria-busy={busy !== null}
            checked={state.enabled}
            disabled={busy !== null || !state.created}
            onCheckedChange={(checked) => void act(checked ? "enable" : "disable")}
            className="mt-0.5"
          />
        </div>

        {/* Loading is a state, not an absence. The panel used to render
            nothing here until the fetch answered, which read as a component
            that had failed to render rather than one that was asking. */}
        {!loaded ? (
          <p className="mt-3 text-xs text-muted-foreground">{t("assistant.credential.status.loading")}</p>
        ) : !state.created ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <p className="text-xs text-muted-foreground">{t("assistant.credential.notCreated")}</p>
            <Button size="sm" disabled={busy !== null} onClick={() => void act("create")}>
              {busy === "create" ? t("assistant.credential.creating") : t("assistant.credential.create")}
            </Button>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => void act("rotate")}
              title={t("assistant.credential.rotateHint")}
            >
              {busy === "rotate" ? t("assistant.credential.rotating") : t("assistant.credential.rotate")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={busy !== null}
              onClick={() => void act("remove")}
            >
              {busy === "remove" ? t("assistant.credential.removing") : t("assistant.credential.remove")}
            </Button>
          </div>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-2 py-1.5 text-xs text-destructive"
        >
          {/* The store hands over a code and the server's own text; the
              sentence is made here, where `t` lives. */}
          {apiErrorMessage(t, error.code, error.message)}
        </p>
      )}
    </div>
  );
}

/**
 * Which credential the next call on this screen uses.
 *
 * Stays with the screen that spends it. The switch that decides whether account
 * calls are allowed at all lives in the settings screen; this is just the
 * per-screen choice between that account and a key the user pastes here.
 */
export function CredentialChoice({
  mode,
  onModeChange,
  relayKey,
  onRelayKeyChange,
  accountBlockedReason,
  modeLabels,
  extraOption,
  hideKeyField,
  keyFieldLabel,
  variant = "rows",
}: {
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  relayKey: string;
  onRelayKeyChange: (value: string) => void;
  accountBlockedReason?: string | null;
  /**
   * What the two options are called on this screen.
   *
   * The assistant settings call them "my account identity" and "my own key",
   * because there they choose who pays. The test page calls them 本账号 and
   * 服务密钥, because there they choose which credential the call presents.
   */
  modeLabels?: { account: string; key: string };
  /** A third choice owned by the screen (the test page's 其他服务商). */
  extraOption?: { label: string; selected: boolean; onSelect: () => void };
  /** Hide the key field while a screen-owned third option is selected. */
  hideKeyField?: boolean;
  /** What the key field itself is called, when the screen says it differently. */
  keyFieldLabel?: string;
  /** Rows (default) or one native select. Same choice, two densities. */
  variant?: "rows" | "select";
}) {
  const t = useT();
  const { data: state, loaded, busy, mutate } = useCredentialStore();
  /**
   * Per instance, and both of them.
   *
   * The radio `name` was a constant, which is invisible until the page mounts
   * two of these: the model test page has a chat tester and a media tester, and
   * the assistant drawer has a third. Native radio grouping is by name across
   * the whole document, not by component, so picking one option in one panel
   * silently unchecked the identically named radio in the others — while each
   * panel's `checked` is controlled by its own state and knew nothing about it.
   * The result was a dot on screen that did not match the state the next call
   * would be made with.
   *
   * `useId` is already how the key field's id is made unique, one line down, for
   * the same reason and on the same page.
   */
  const instanceId = useId();
  const keyFieldId = `${instanceId}-key`;
  const modeGroup = `${instanceId}-mode`;

  /**
   * Whether the account option has ever been picked on purpose. Until it has,
   * the panel is allowed to move the selection itself.
   */
  const userPickedRef = useRef(false);

  const blockedReason = accountBlockedReason ?? null;
  const canUseAccount = state.created && state.enabled && !blockedReason;

  useEffect(() => {
    // A screen-owned third option (其他服务商) is not one of the two this panel
    // reconciles; moving the selection under it would fight the reader.
    if (extraOption?.selected) return;
    const next = reconcileMode({
      loaded,
      canUseAccount,
      mode,
      userPicked: userPickedRef.current,
      hasKey: Boolean(relayKey.trim()),
    });
    if (next !== mode) onModeChange(next);
  }, [loaded, canUseAccount, mode, onModeChange, relayKey, extraOption?.selected]);

  const choose = useCallback(
    (next: Mode) => {
      userPickedRef.current = true;
      onModeChange(next);
    },
    [onModeChange],
  );

  const accountLook = optionAppearance({
    selected: mode === "account" && !extraOption?.selected,
    available: canUseAccount,
  });
  const keyLook = optionAppearance({
    selected: mode === "key" && !extraOption?.selected,
    available: true,
  });

  return (
    <div className="space-y-3">

      {/* ---- which credential the next call uses ---- */}
      {variant === "select" ? (
        <>
          <Select
            label={t("assistant.credential.which")}
            value={extraOption?.selected ? "other" : mode}
            onChange={(e) => {
              const next = e.target.value;
              if (next === "other") {
                extraOption?.onSelect();
                return;
              }
              choose(next as Mode);
            }}
          >
            <option value="account" disabled={!canUseAccount}>
              {modeLabels?.account ?? t("assistant.credential.modeAccount")}
            </option>
            <option value="key">{modeLabels?.key ?? t("assistant.credential.modeKey")}</option>
            {extraOption && <option value="other">{extraOption.label}</option>}
          </Select>
          {!canUseAccount && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              {blockedReason ?? (
                <>
                  <span>{t("assistant.credential.modeAccountLocked")}</span>
                  <CredentialEnableControl />
                  <a href="/dashboard#assistant-key" className="text-primary underline underline-offset-2">
                    {t("assistant.credential.viewKeyList")}
                  </a>
                </>
              )}
            </p>
          )}
        </>
      ) : (
      <fieldset className="space-y-2">
        <legend className="sr-only">{t("assistant.credential.which")}</legend>

        <label
          className={`flex items-start gap-2 rounded-md border px-2.5 py-2 text-sm ${accountLook.className} ${
            canUseAccount ? "cursor-pointer" : "cursor-not-allowed"
          }`}
        >
          <input
            type="radio"
            name={modeGroup}
            className="mt-0.5 accent-primary"
            checked={mode === "account" && !extraOption?.selected}
            disabled={!canUseAccount}
            onChange={() => choose("account")}
          />
          <span>
            {modeLabels?.account ?? t("assistant.credential.modeAccount")}
            {!canUseAccount && (
              <span className="block text-xs text-muted-foreground">
                {blockedReason ?? (
                  /* The pointer belongs on the disabled option itself: that is
                     where the reader is looking, and a paragraph elsewhere left
                     the radio looking broken rather than unavailable. */
                  <>
                    {t("assistant.credential.modeAccountLocked")}{" "}
                    <a href="/dashboard#assistant-key" className="text-primary underline underline-offset-2">
                      {t("assistant.credential.viewKeyList")}
                    </a>
                  </>
                )}
              </span>
            )}
          </span>
        </label>

        <label
          className={`flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 text-sm ${keyLook.className}`}
        >
          <input
            type="radio"
            name={modeGroup}
            className="mt-0.5 accent-primary"
            checked={mode === "key" && !extraOption?.selected}
            onChange={() => choose("key")}
          />
          <span>{modeLabels?.key ?? t("assistant.credential.modeKey")}</span>
        </label>

        {extraOption && (
          <label
            className={`flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 text-sm ${
              extraOption.selected
                ? "border-primary bg-primary/5 font-medium text-foreground"
                : "border-border text-muted-foreground hover:bg-muted/50"
            }`}
          >
            <input
              type="radio"
              name={modeGroup}
              className="mt-0.5 accent-primary"
              checked={extraOption.selected}
              onChange={extraOption.onSelect}
            />
            <span>{extraOption.label}</span>
          </label>
        )}
      </fieldset>
      )}

      {variant === "rows" && !canUseAccount && !blockedReason && (
        /* One click from the place the reader hit the wall, with the name of
           the key they are looking for in the dashboard: the prompt has to
           point at 「AI 助手专用」, not at an unnamed "credential". */
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-xs text-warning-foreground dark:text-warning">
          <span className="min-w-0 flex-1">
            {state.created
              ? t("assistant.credential.chatBannerOff")
              : t("assistant.credential.testNeeds")}
          </span>
          <CredentialEnableControl />
          <a
            href="/dashboard#assistant-key"
            className="shrink-0 text-primary underline underline-offset-2"
          >
            {t("assistant.credential.viewKeyList")}
          </a>
        </div>
      )}

      {mode === "key" && !hideKeyField && (
        <div className="space-y-1.5">
          <label htmlFor={keyFieldId} className="block text-sm font-medium text-foreground">
            {keyFieldLabel ?? t("assistant.credential.keyLabel")}
          </label>
          <input
            id={keyFieldId}
            type="password"
            autoComplete="off"
            placeholder="sk-relay-..."
            value={relayKey}
            onChange={(e) => onRelayKeyChange(e.target.value)}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
          />
          <p className="text-xs text-muted-foreground">{t("assistant.credential.keyHint")}</p>
        </div>
      )}
    </div>
  );
}

/**
 * The one-click create-or-enable button, shared by every screen where the
 * account path is unavailable.
 *
 * Creating a credential switches it on from the start on the server, so a new
 * account gets there in one press either way; a credential that exists but was
 * switched off is enabled with the same press. Renders nothing once the
 * credential is usable, so callers can mount it unconditionally beside their
 * explanation.
 */
export function CredentialEnableControl({
  onDone,
  className,
}: {
  onDone?: () => void;
  className?: string;
}) {
  const t = useT();
  const { data: state, loaded, busy, error, mutate } = useCredentialStore();
  if (!loaded || (state.created && state.enabled)) return null;
  const action: CredentialAction = state.created ? "enable" : "create";
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-2", className)}>
      <Button
        type="button"
        size="sm"
        disabled={busy !== null}
        onClick={async () => {
          const ok = await mutate(action);
          if (ok) onDone?.();
        }}
      >
        {busy === "create"
          ? t("assistant.credential.creating")
          : busy === "enable"
            ? t("assistant.credential.enabling")
            : state.created
              ? t("assistant.credential.enableNow")
              : t("assistant.credential.create")}
      </Button>
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {apiErrorMessage(t, error.code, error.message)}
        </span>
      )}
    </span>
  );
}
