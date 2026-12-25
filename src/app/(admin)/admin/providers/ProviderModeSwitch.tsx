"use client";

/**
 * src/app/(admin)/admin/providers/ProviderModeSwitch.tsx
 *
 * Which protocol configuration the provider editor shows.
 *
 * Raw passthrough is the primary, recommended mode. Protocol translation
 * (preset / custom) is offered as an opt-in beta alternative because it can
 * drop vendor-specific parameters or fail on strict validation.
 */
import type { ReactNode } from "react";
import { Select } from "@/components/ui/Select";
import { Badge } from "@/components/ui/Badge";
import { useT } from "@/components/i18n/I18nProvider";
import { isBetaProtocolMode, type ProtocolMode } from "@/lib/protocol/surface-routes";

export function ProviderModeSwitch({
  mode,
  onChange,
  interfaceCount,
}: {
  mode: ProtocolMode;
  onChange: (mode: ProtocolMode) => void;
  /** How many interfaces have a parameter rule written, for the custom option. */
  interfaceCount: number;
}) {
  const t = useT();

  const bodies: Record<ProtocolMode, ReactNode> = {
    passthrough: t("admin.providers.mode.passthroughBody"),
    preset: t("admin.providers.mode.presetBody"),
    custom: t("admin.providers.mode.customBody"),
  };

  return (
    <div className="space-y-2">
      <Select
        label={t("admin.providers.modeLabel")}
        value={mode}
        onChange={(e) => onChange(e.target.value as ProtocolMode)}
        labelHint={bodies[mode]}
      >
        <optgroup label={t("admin.providers.mode.groupPassthrough")}>
          <option value="passthrough">{t("admin.providers.mode.passthrough")}</option>
        </optgroup>
        <optgroup label={t("admin.providers.mode.groupProtocol")}>
          <option value="preset">{t("admin.providers.mode.preset")}</option>
          <option value="custom">
            {t("admin.providers.mode.custom")}
            {interfaceCount > 0
              ? ` · ${t("admin.textSpec.mode.configured", { n: interfaceCount })}`
              : ""}
          </option>
        </optgroup>
      </Select>
      {isBetaProtocolMode(mode) && (
        <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning-foreground dark:text-warning">
          <Badge tone="warning">{t("admin.providers.mode.beta")}</Badge>
          <span>{t("admin.providers.mode.betaNotice")}</span>
        </div>
      )}
    </div>
  );
}
