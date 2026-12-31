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
import {
  Table,
  THead,
  TBody,
  TR,
  TH,
  TD,
  EmptyState,
} from "@/components/ui/Table";
import { DataTable } from "@/components/shared/DataTable";
import { MobileRowDetail, DetailItem } from "@/components/shared/MobileRowDetail";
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
  const providers = (await listMediaProviders()).map(toPublicMediaProvider);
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
      actions={<CreateMediaProviderButton templates={templates} />}
    >
      {/* `padded={false}` like the users table: the header band is a surface
          of its own, and a gutter around it makes the list look like a box
          floating inside the card. The empty state carries its own padding. */}
      <Card padded={false} className="overflow-hidden">
        {providers.length === 0 ? (
          <div className="p-4 sm:p-6">
            <EmptyState
              icon={<ImageIcon className="h-5 w-5" />}
              title={t("admin.mediaProviders.empty")}
              description={t("admin.mediaProviders.empty.description")}
            />
          </div>
        ) : (
          <DataTable bare className="admin-stack">
            <THead>
              <TR>
                <TH>{t("admin.mediaProviders.name")}</TH>
                <TH>{t("admin.mediaProviders.capabilities")}</TH>
                <TH>{t("admin.mediaProviders.baseUrl")}</TH>
                <TH>{t("admin.providers.table.models")}</TH>
                <TH>{t("dashboard.table.status")}</TH>
                <TH className="w-32">{t("common.actions")}</TH>
              </TR>
            </THead>
            <TBody>
              {providers.map((p) => (
                <TR key={p.id}>
                  <TD data-role="name">
                    <div className="flex min-w-0 flex-wrap items-center gap-2 font-medium text-foreground">
                      <span className="min-w-0 break-words">{p.name}</span>
                      {/* Only a passthrough provider is worth a badge: it is the
                          one whose routes a client may use differ. */}
                      <Badge
                        tone={isPassthroughMode(p.mode) ? "neutral" : "info"}
                        title={
                          isPassthroughMode(p.mode) && p.passthroughPaths.length > 0
                            ? p.passthroughPaths.join(t("common.listSeparator"))
                            : undefined
                        }
                      >
                        {p.mode === "preset" && p.presetId
                          ? `${t("admin.mediaProviders.mode.preset")} · ${p.presetId}`
                          : t(`admin.mediaProviders.mode.${p.mode}`)}
                      </Badge>
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">{p.id}</div>
                  </TD>
                  <TD data-secondary>
                    {isPassthroughMode(p.mode) ? (
                      // No spec routes are served, so listing capabilities
                      // would describe something nobody can call.
                      <span className="text-muted-foreground">—</span>
                    ) : p.specs.length === 0 ? (
                      <Badge tone="neutral">—</Badge>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {/*
                          One badge per capability, not per spec. A provider
                          may hold two specs of the same capability — a vendor
                          that ships a v1 and a v2 API — and listing the specs
                          one by one printed the same capability twice, side
                          by side, with nothing to tell them apart.
                        */}
                        {servedCapabilities(p.specs).map((served) => (
                          <Badge
                            key={served.capability}
                            tone="primary"
                            title={
                              served.models.length > 0
                                ? served.models.join(t("common.listSeparator"))
                                : undefined
                            }
                          >
                            {served.capability}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </TD>
                  {/* Truncated like the providers table: the address is the
                      longest string in the row and it was setting the width. */}
                  <TD data-secondary className="hidden text-muted-foreground md:table-cell">
                    <code
                      className="block max-w-[18rem] truncate text-xs"
                      title={p.baseUrl || undefined}
                    >
                      {p.baseUrl || "—"}
                    </code>
                  </TD>
                  <TD data-secondary className="hidden text-muted-foreground md:table-cell">
                    {t("common.models", { count: Object.keys(p.models).length })}
                  </TD>
                  <TD data-role="status">
                    <StatusTag tone={p.enabled ? "success" : "neutral"}>
                      {p.enabled
                        ? t("dashboard.status.enabled")
                        : t("dashboard.status.disabled")}
                    </StatusTag>
                  </TD>
                  <TD className="" data-role="actions">
                    <MediaProviderActions provider={p} templates={templates} />
                  </TD>
                <MobileRowDetail>
                  <DetailItem label={t("admin.mediaProviders.capabilities")}>{isPassthroughMode(p.mode) ? "—" : servedCapabilities(p.specs).map((served) => served.capability).join(t("common.listSeparator")) || "—"}</DetailItem>
                  <DetailItem label={t("admin.mediaProviders.baseUrl")}>{p.baseUrl || "—"}</DetailItem>
                  <DetailItem label={t("admin.providers.table.models")}>{t("common.models", { count: Object.keys(p.models).length })}</DetailItem>
                </MobileRowDetail>
                </TR>
              ))}
            </TBody>
          </DataTable>
        )}
      </Card>
    </ProvidersShell>
  );
}
