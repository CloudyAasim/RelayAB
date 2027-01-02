/**
 * app/(admin)/admin/providers/media/page.tsx
 *
 * Media providers in the shared workspace: a searchable directory plus each
 * provider's detail (enable switch, edit/delete, capabilities and the model
 * list), with the full editor (base URL, models, specs) behind the actions.
 */
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listMediaProviders, toPublicMediaProvider } from "@/lib/db/media-providers";
import { MEDIA_TEMPLATES } from "@/lib/media/seeds";
import { isPassthroughMode, servedCapabilities } from "@/lib/media/spec";
import { EmptyState } from "@/components/ui/Table";
import { ProviderWorkspace } from "@/components/shared/ProviderWorkspace";
import { CreateMediaProviderButton } from "./CreateMediaProviderButton";
import { MediaProviderDetail } from "./MediaProviderDetail";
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
    <ProvidersShell active="media">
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
            <MediaProviderDetail
              key={p.id}
              provider={p}
              templates={templates}
              keyConfigured={configured.has(p.id)}
            />,
          ]),
        )}
      />
    </ProvidersShell>
  );
}
