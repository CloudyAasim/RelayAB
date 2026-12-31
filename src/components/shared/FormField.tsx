"use client";

import type { ReactNode } from "react";
import { useT } from "@/components/i18n/I18nProvider";

export function FormField({
  label,
  htmlFor,
  hint,
  error,
  required = true,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-foreground">
        {label}
        {!required && <span className="ml-1 text-xs font-normal text-muted-foreground">{t("common.optional")}</span>}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} role="alert" className="text-xs text-destructive">{error}</p>
      ) : hint ? (
        <p id={`${htmlFor}-hint`} className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function FormErrorSummary({ errors }: { errors: Record<string, string[]> | undefined }) {
  const entries = Object.entries(errors ?? {}).filter(([, messages]) => messages.length > 0);
  if (entries.length === 0) return null;
  return (
    <div role="alert" tabIndex={-1} className="rounded-sm border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
      <p className="font-medium">Please fix the following:</p>
      <ul className="mt-1.5 list-inside list-disc space-y-1">
        {entries.map(([field, messages]) => (
          <li key={field}>
            <a href={`#${field}`} className="underline underline-offset-2">
              {field}: {messages[0]}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
