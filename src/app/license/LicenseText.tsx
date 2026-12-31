"use client";

import { CopyButton } from "@/components/docs/CopyButton";
import { useT } from "@/components/i18n/I18nProvider";

/**
 * Copy-to-clipboard button for the MIT license text.
 *
 * Client-side because the clipboard is browser-only; the license body itself
 * is rendered by the server component next to it.
 */
export function LicenseText({ text }: { text: string }) {
  const t = useT();
  return (
    <CopyButton
      value={text}
      label={t("license.copy")}
      copiedLabel={t("license.copied")}
      failedLabel={t("docs.copy.failed")}
      small
      iconClassName="mr-1 h-3.5 w-3.5"
    />
  );
}
