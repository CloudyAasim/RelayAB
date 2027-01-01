/**
 * app/(admin)/admin/media-providers/page.tsx
 *
 * Media providers, listed the same way as chat providers: one collapsed row
 * each, with the full editor (base URL, models, specs) behind the row actions.
 */
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listMediaProviders, toPublicMediaProvider } from "@/lib/db/media-providers";
import { MEDIA_TEMPLATES } from "@/lib/media/seeds";
import { isPassthroughMode, servedCapabilities } from "@/lib/media/spec";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Table";
import { ProviderWorkspace } from "@/components/shared/ProviderWorkspace";
import { ProviderDetailFrame } from "@/components/shared/ProviderDetailFrame";
import { StatusTag } from "@/components/shared/StatusTag";
import { Badge } from "@/components/ui/Badge";
import { CreateMediaProviderButton } from "./CreateMediaProviderButton";
import { MediaProviderActions } from "./MediaProviderActions";
import { getT } from "@/lib/i18n/server";
import { ProvidersShell } from "@/components/admin/ProvidersShell";
import { Image as ImageIcon } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function MediaProvidersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const { t } = await getT();
  const raw = await listMediaProviders();
  const providers = raw.map(toPublicMediaProvider);
  // Only a boolean reaches the client: whether a key exists, never its value.
  const configured = new Set(raw.filter((r) => Boolean(r.encryptedApiKey)).map((r) => r.id));
  const templates = Object.entries(MEDIA_TEMPLATES).map(([id, template]) => ({
    id,
    name: template.name,
    baseUrl: template.baseUrl,
    models: template.models,
    specs: template.specs,
  }));

  return (
    <ProvidersShell
      active="media"
    >
      {/* `padded={false}` like the users table: the header band is a surface
          of its own, and a gutter around it makes the list look like a box
          floating inside the card. The empty state carries its own padding. */}
      <ProviderWorkspace
        items={providers.map((p) => ({
          id: p.id,
          name: p.name,
          enabled: p.enabled,
          meta: isPassthroughMode(p.mode)
            ? t("admin.mediaProviders.mode.passthrough")
            : servedCapabilities(p.specs).map((served) => served.capability).join(t("common.listSeparator")),
          icon: "image",
        }))}
        addSlot={<CreateMediaProviderButton templates={templates} />}
        empty={
          <EmptyState
            icon={<ImageIcon className="h-5 w-5" />}
            title={t("admin.mediaProviders.empty")}
            description={t("admin.mediaProviders.empty.description")}
          />
        }
        labels={{
          list: t("admin.providers.ws.list"),
          search: t("admin.providers.ws.search"),
          filter: t("admin.providers.ws.filter"),
          all: t("admin.providers.ws.all"),
          enabled: t("dashboard.status.enabled"),
          disabled: t("dashboard.status.disabled"),
          noMatch: t("admin.providers.ws.noMatch"),
          empty: t("admin.mediaProviders.empty"),
          back: t("admin.providers.ws.back"),
        }}
        details={Object.fromEntries(
          providers.map((p) => [
            p.id,
            <ProviderDetailFrame
              key={p.id}
              name={p.name}
              status={
                <StatusTag tone={p.enabled ? "success" : "neutral"}>
                  {p.enabled ? t("dashboard.status.enabled") : t("dashboard.status.disabled")}
                </StatusTag>
              }
              actions={<MediaProviderActions provider={p} templates={templates} />}
              addressLabel={t("admin.mediaProviders.baseUrl")}
              address={p.baseUrl}
              keyLabel={t("admin.providers.ws.key")}
              keyConfigured={configured.has(p.id)}
              keyConfiguredText={t("admin.providers.ws.keyConfigured")}
              keyMissingText={t("admin.providers.ws.keyMissing")}
            >
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">{t("admin.mediaProviders.capabilities")}</p>
                <div className="flex flex-wrap gap-1">
                  {isPassthroughMode(p.mode) ? (
                    <Badge tone="neutral">{t("admin.mediaProviders.mode.passthrough")}</Badge>
                  ) : (
                    servedCapabilities(p.specs).map((served) => (
                      <Badge key={served.capability} tone="primary">{served.capability}</Badge>
                    ))
                  )}
                </div>
                <p className="text-xs font-medium text-muted-foreground">{t("admin.providers.table.models")}</p>
                <div className="flex flex-wrap gap-1">
                  {Object.keys(p.models).map((id) => (
                    <code key={id} className="max-w-full truncate rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{id}</code>
                  ))}
                </div>
              </div>
            </ProviderDetailFrame>,
          ]),
        )}
      />
    </ProvidersShell>
  );
}
