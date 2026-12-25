"use client";

/**
 * src/app/(admin)/admin/providers/ProviderModeSwitch.tsx
 *
 * Which protocol configuration the provider editor shows:
 * 预设模式 / 自定义模式 / 透传模式.
 */
import type { ReactNode } from "react";
import { Select } from "@/components/ui/Select";
import { useT } from "@/components/i18n/I18nProvider";
import type { ProtocolMode } from "@/lib/protocol/surface-routes";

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
    preset: t("admin.providers.mode.presetBody"),
    custom: t("admin.providers.mode.customBody"),
    passthrough: (
      <>
        {t("admin.providers.mode.passthroughBody")}
        <br />
        {t("admin.providers.routes.passthroughNote")}
      </>
    ),
  };

  return (
    <Select
      label={t("admin.providers.modeLabel")}
      value={mode}
      onChange={(e) => onChange(e.target.value as ProtocolMode)}
      labelHint={bodies[mode]}
    >
      <option value="preset">{t("admin.providers.mode.preset")}</option>
      <option value="custom">
        {t("admin.providers.mode.custom")}
        {interfaceCount > 0
          ? ` · ${t("admin.textSpec.mode.configured", { n: interfaceCount })}`
          : ""}
      </option>
      <option value="passthrough">{t("admin.providers.mode.passthrough")}</option>
    </Select>
  );
}
