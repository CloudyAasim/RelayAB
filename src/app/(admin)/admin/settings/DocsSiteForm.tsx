"use client";

/**
 * src/app/(admin)/admin/settings/DocsSiteForm.tsx
 *
 * The site's own copy, and whether the public docs publish the catalogue.
 *
 * Its own form and its own save, sending only these four keys. It used to share
 * a button with the custom pages and the model notes, so saving a corrected
 * support contact also rewrote both of those from whatever the form was
 * holding.
 *
 * The announcement textarea that used to sit between the description and the
 * support contact is gone: a notice has a lifetime, and a field on this card
 * could not express one. It lives at `/admin/announcements` now.
 */
import { useState } from "react";
import { CollapsibleCard } from "@/components/ui/CollapsibleCard";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { SwitchField } from "@/components/ui/Switch";
import { useT } from "@/components/i18n/I18nProvider";
import { useSettingsSave } from "@/components/admin/useSettingsSave";
import type { SiteIcon } from "@/lib/db/settings";
import { SiteIconsForm } from "./SiteIconsForm";

export interface SiteDocsValues {
  siteName?: string;
  siteDescription?: string;
  supportContact?: string;
  publicCatalog?: boolean;
}

/** The request body for this form, and nothing else. */
export function docsSitePayload(v: SiteDocsValues): Record<string, unknown> {
  return {
    siteName: v.siteName ?? "",
    siteDescription: v.siteDescription ?? "",
    supportContact: v.supportContact ?? "",
    publicCatalog: v.publicCatalog ?? false,
  };
}

export function DocsSiteForm({
  initial,
  icons = [],
  defaultOpen = false,
  mobileMeta = false,
}: {
  initial: SiteDocsValues;
  /** Uploaded app/favicon icons; edited and saved separately from the text fields. */
  icons?: SiteIcon[];
  /** The settings page folds this card; elsewhere it may be the main content. */
  defaultOpen?: boolean;
  mobileMeta?: boolean;
}) {
  const t = useT();
  const { save, busy, message, reset } = useSettingsSave();
  const [siteName, setSiteName] = useState(initial.siteName ?? "");
  const [siteDescription, setSiteDescription] = useState(initial.siteDescription ?? "");
  const [supportContact, setSupportContact] = useState(initial.supportContact ?? "");
  const [publicCatalog, setPublicCatalog] = useState(initial.publicCatalog ?? false);

  return (
    <CollapsibleCard
      title={t("admin.docsSettings.siteTitle")}
      meta={siteName.trim() || t("admin.docsSettings.siteUnset")}
      defaultOpen={defaultOpen}
      mobileMeta={mobileMeta}
      keepMounted
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label={t("admin.docsSettings.siteName")}
          labelHint={t("admin.docsSettings.siteNameHint")}
          value={siteName}
          onChange={(e) => {
            setSiteName(e.target.value);
            reset();
          }}
        />
        <Input
          label={t("admin.docsSettings.supportContact")}
          labelHint={t("admin.docsSettings.supportContactHint")}
          value={supportContact}
          onChange={(e) => {
            setSupportContact(e.target.value);
            reset();
          }}
        />
        <div className="sm:col-span-2">
          <Input
            label={t("admin.docsSettings.siteDescription")}
            value={siteDescription}
            onChange={(e) => {
              setSiteDescription(e.target.value);
              reset();
            }}
          />
        </div>
        {/*
          The one setting on this page that is a yes/no about the whole site,
          so it gets the switch treatment: a row with a name, a sentence that
          says what turning it on actually publishes, and the control on the
          right. It used to be a checkbox under a text input, where it read as
          one more field to fill in.
        */}
        <div className="sm:col-span-2">
          <SwitchField
            id="docs-public-catalog"
            label={t("admin.docsSettings.publicCatalog")}
            labelHint={t("admin.docsSettings.publicCatalogHint")}
            checked={publicCatalog}
            onCheckedChange={(next) => {
              setPublicCatalog(next);
              reset();
            }}
          />
        </div>
      </div>

      <div className="mt-4 flex items-center gap-3">
        <Button
          onClick={() =>
            save(
              docsSitePayload({
                siteName,
                siteDescription,
                supportContact,
                publicCatalog,
              }),
            )
          }
          disabled={busy}
        >
          {busy ? t("admin.docsSettings.saving") : t("admin.docsSettings.save")}
        </Button>
        {message && (
          <span className={`text-sm ${message.ok ? "text-muted-foreground" : "text-destructive"}`}>
            {message.text}
          </span>
        )}
      </div>

      <SiteIconsForm initial={icons} />
    </CollapsibleCard>
  );
}
