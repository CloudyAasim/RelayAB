"use client";

/**
 * Per-model request parameters for one entry in a local plan's pool.
 *
 * Each pool entry names one provider and one model, and each model's upstream
 * interface differs: one takes `reasoning_effort`, another only `thinking.type`,
 * a third a vendor-specific field. A single plan-wide setting could not be right
 * for all of them, so the editor lives on each pool row and the chosen entry's
 * parameters are what the gateway forces onto requests routed to it.
 */
import { useState } from "react";
import { Input, Textarea } from "@/components/ui/Input";
import { NumericInput } from "@/components/ui/NumericInput";
import { Select } from "@/components/ui/Select";
import { useT } from "@/components/i18n/I18nProvider";
import { parseNumberShorthand } from "@/lib/format/number";
import {
  LOCAL_PLAN_PROTECTED_PARAMETERS,
  LOCAL_PLAN_REASONING_LEVELS,
  LOCAL_PLAN_THINKING_TYPES,
  buildLocalPlanParameters,
  readLocalPlanParameterDraft,
  summarizeLocalPlanParameters,
  type LocalPlanParameterDraft,
} from "@/lib/plans/parameters";

export function PoolParametersEditor({
  rowKey,
  parameters,
  onChange,
  onError,
}: {
  rowKey: string;
  parameters: Record<string, unknown>;
  onChange: (parameters: Record<string, unknown>) => void;
  /** A client-side validation message, or null once the draft is valid again. */
  onError: (message: string | null) => void;
}) {
  const t = useT();
  const [initial] = useState(() => readLocalPlanParameterDraft(parameters));
  const [draft, setDraft] = useState<LocalPlanParameterDraft>(initial);
  const [reasoningCustom, setReasoningCustom] = useState(() => {
    const value = initial.reasoningEffort.trim();
    return value !== "" && !(LOCAL_PLAN_REASONING_LEVELS as readonly string[]).includes(value);
  });

  function commit(next: LocalPlanParameterDraft) {
    setDraft(next);

    let extra: Record<string, unknown> = {};
    if (next.extraJson.trim()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(next.extraJson);
      } catch {
        onError(t("admin.plans.parameters.invalidJson"));
        return;
      }
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        onError(t("admin.plans.parameters.invalidJson"));
        return;
      }
      extra = parsed as Record<string, unknown>;
    }

    const protectedKey = Object.keys(extra).find((key) =>
      (LOCAL_PLAN_PROTECTED_PARAMETERS as readonly string[]).includes(key),
    );
    if (protectedKey) {
      onError(t("admin.plans.parameters.protectedKey", { key: protectedKey }));
      return;
    }

    const temperatureValue = parseNumberShorthand(next.temperature);
    const topPValue = parseNumberShorthand(next.topP);
    const maxTokensValue = parseNumberShorthand(next.maxTokens);
    if (temperatureValue !== null && temperatureValue < 0) {
      onError(t("admin.plans.parameters.temperatureInvalid"));
      return;
    }
    if (topPValue !== null && (topPValue < 0 || topPValue > 1)) {
      onError(t("admin.plans.parameters.topPInvalid"));
      return;
    }
    if (maxTokensValue !== null && (!Number.isInteger(maxTokensValue) || maxTokensValue <= 0)) {
      onError(t("admin.plans.parameters.maxTokensInvalid"));
      return;
    }

    onError(null);
    onChange(
      buildLocalPlanParameters({
        reasoningEffort: next.reasoningEffort,
        thinkingType: next.thinkingType,
        temperature: temperatureValue,
        topP: topPValue,
        maxTokens: maxTokensValue,
        extra,
      }),
    );
  }

  const summary = summarizeLocalPlanParameters(parameters);

  return (
    <details className="mt-3 rounded-md border border-border px-3 py-2">
      <summary className="cursor-pointer text-xs font-medium text-foreground">
        {t("admin.plans.parameters.title")}
        {summary.length > 0 && (
          <span className="ml-2 font-normal text-muted-foreground">{summary.join(" · ")}</span>
        )}
      </summary>

      <p className="mt-2 text-xs text-muted-foreground">{t("admin.plans.parameters.hint")}</p>

      <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <Select
            id={`pool-${rowKey}-reasoning-effort`}
            label={t("admin.plans.parameters.reasoningEffort")}
            labelHint={t("admin.plans.parameters.reasoningEffort.hint")}
            value={reasoningCustom ? "__custom__" : draft.reasoningEffort}
            onChange={(e) => {
              if (e.target.value === "__custom__") {
                setReasoningCustom(true);
                return;
              }
              setReasoningCustom(false);
              commit({ ...draft, reasoningEffort: e.target.value });
            }}
          >
            <option value="">{t("admin.plans.parameters.unset")}</option>
            {LOCAL_PLAN_REASONING_LEVELS.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
            <option value="__custom__">{t("admin.plans.parameters.reasoningCustom")}</option>
          </Select>
          {reasoningCustom && (
            <Input
              id={`pool-${rowKey}-reasoning-effort-custom`}
              className="mt-2 font-mono"
              value={draft.reasoningEffort}
              onChange={(e) => commit({ ...draft, reasoningEffort: e.target.value })}
              placeholder={t("admin.plans.parameters.reasoningCustomPlaceholder")}
              spellCheck={false}
            />
          )}
        </div>

        <Select
          id={`pool-${rowKey}-thinking-type`}
          label={t("admin.plans.parameters.thinkingType")}
          labelHint={t("admin.plans.parameters.thinkingType.hint")}
          value={draft.thinkingType}
          onChange={(e) => commit({ ...draft, thinkingType: e.target.value })}
        >
          <option value="">{t("admin.plans.parameters.unset")}</option>
          {LOCAL_PLAN_THINKING_TYPES.map((type) => (
            <option key={type} value={type}>
              {t(`admin.plans.parameters.thinkingType.${type}`)}
            </option>
          ))}
        </Select>

        <NumericInput
          id={`pool-${rowKey}-temperature`}
          allowBlank
          label={t("admin.plans.parameters.temperature")}
          value={parseNumberShorthand(draft.temperature)}
          onChange={(value) =>
            commit({ ...draft, temperature: value === null ? "" : String(value) })
          }
        />
        <NumericInput
          id={`pool-${rowKey}-top-p`}
          allowBlank
          label={t("admin.plans.parameters.topP")}
          value={parseNumberShorthand(draft.topP)}
          onChange={(value) => commit({ ...draft, topP: value === null ? "" : String(value) })}
        />
        <NumericInput
          id={`pool-${rowKey}-max-tokens`}
          allowBlank
          integer
          label={t("admin.plans.parameters.maxTokens")}
          value={parseNumberShorthand(draft.maxTokens)}
          onChange={(value) =>
            commit({ ...draft, maxTokens: value === null ? "" : String(value) })
          }
        />
      </div>

      <Textarea
        id={`pool-${rowKey}-extra-params`}
        className="mt-3"
        label={t("admin.plans.parameters.extra")}
        labelHint={t("admin.plans.parameters.extra.hint")}
        value={draft.extraJson}
        onChange={(e) => commit({ ...draft, extraJson: e.target.value })}
        rows={3}
        spellCheck={false}
      />
    </details>
  );
}
