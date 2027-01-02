/**
 * app/(admin)/admin/providers/search/page.tsx
 *
 * The search backends in the shared provider workspace: a searchable directory
 * plus each backend's real detail (enable switch, edit/test/default/delete).
 *
 * The rows are the switch: search is on when at least one enabled row can
 * answer, off when they are all disabled. A row that is enabled but cannot
 * answer says why in its detail, so "enabled" is never mistaken for "usable".
 * The environment fallback (SEARXNG_URL / TAVILY_API_KEY / BRAVE_SEARCH_API_KEY)
 * is editable only in the empty state, the one moment it is what serves.
 */
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/session";
import {
  listSearchProviders,
  toPublicSearchProvider,
  type PublicSearchProvider,
} from "@/lib/db/search-providers";
import { getSettings } from "@/lib/db/settings";
import { activeSearchBackendInfo, searchServiceUsability, searchServices } from "@/lib/search/resolve";
import { SEARCH_TEMPLATES } from "@/lib/search/templates";
import { specDrift, type SpecDrift } from "@/lib/search/drift";
import { EmptyState } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { ProvidersShell } from "@/components/admin/ProvidersShell";
import { ProviderWorkspace } from "@/components/shared/ProviderWorkspace";
import { getT } from "@/lib/i18n/server";
import { CreateSearchProviderButton } from "./CreateSearchProviderButton";
import { SearchProviderDetail } from "./SearchProviderDetail";
import { EnvFallbackPrice } from "./EnvFallbackPrice";

export const dynamic = "force-dynamic";

/** The built-in templates, as the form needs them: plain documents it can import, edit and save back. */
const TEMPLATE_OPTIONS = SEARCH_TEMPLATES.map((template) => ({
  id: template.id,
  name: template.name,
  description: template.description,
  spec: template.spec,
}));

function kindLabel(t: (key: string) => string, kind: PublicSearchProvider["kind"]): string {
  return t(`admin.searchProviders.kinds.${kind}`);
}

/** How a stored spec compares to the template it came from; the differing paths live in the tooltip. */
function SpecBadge({
  drift,
  t,
}: {
  drift: SpecDrift;
  t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  if (drift.kind === "in-sync") {
    return <Badge tone="success">{t("admin.searchProviders.drift.inSync")}</Badge>;
  }
  if (drift.kind === "differs") {
    return (
      <span title={drift.paths.join("\n")}>
        <Badge tone="warning">
          {t("admin.searchProviders.drift.differs", { count: drift.paths.length })}
        </Badge>
      </span>
    );
  }
  return <Badge tone="info">{t("admin.searchProviders.drift.noTemplate")}</Badge>;
}

export default async function SearchAdminPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const { t } = await getT();
  const [settings, records] = await Promise.all([getSettings(), listSearchProviders()]);
  // The resolver's own answer, computed from the rows this page already read.
  const backend = await activeSearchBackendInfo(process.env, records);
  const providers = records.map(toPublicSearchProvider);

  // Why each row cannot answer, when it cannot — said in its detail, not skipped in silence.
  const unusable = new Map(
    providers
      .map((p) => [p.id, searchServiceUsability(records.find((r) => r.id === p.id)!).reason] as const)
      .filter(([, reason]) => Boolean(reason)),
  );
  const services = searchServices(records);
  // The default is what the operator marked in settings, not what the resolver happens to answer.
  const defaultServiceId = settings.searchDefaultServiceId ?? null;

  return (
    <ProvidersShell active="search">
      {backend.unusableReason && services.length === 0 && (
        <div className="mb-4 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {t("admin.searchProviders.notWorking", { reason: backend.unusableReason })}
        </div>
      )}

      <ProviderWorkspace
        items={providers.map((p) => ({
          id: p.id,
          name: p.name,
          enabled: p.enabled,
          meta: kindLabel(t, p.kind),
          icon: "search",
        }))}
        addSlot={<CreateSearchProviderButton templates={TEMPLATE_OPTIONS} />}
        empty={<EmptyState title={t("admin.searchProviders.empty")} description={t("admin.searchProviders.emptyHint")} />}
        labels={{
          list: t("admin.providers.ws.list"),
          search: t("admin.providers.ws.search"),
          filter: t("admin.providers.ws.filter"),
          all: t("admin.providers.ws.all"),
          enabled: t("dashboard.status.enabled"),
          disabled: t("dashboard.status.disabled"),
          noMatch: t("admin.providers.ws.noMatch"),
          empty: t("admin.searchProviders.empty"),
          back: t("admin.providers.ws.back"),
        }}
        details={Object.fromEntries(
          providers.map((p) => [
            p.id,
            <SearchProviderDetail
              key={p.id}
              provider={p}
              templates={TEMPLATE_OPTIONS}
              isDefault={defaultServiceId === p.serviceId}
              unusableReason={unusable.get(p.id) ?? null}
              specBadge={
                p.spec ? (
                  <SpecBadge drift={specDrift(p.spec)} t={t} />
                ) : (
                  <Badge tone="danger">{t("admin.searchProviders.missingSpec")}</Badge>
                )
              }
              kindText={kindLabel(t, p.kind)}
              drift={p.spec ? specDrift(p.spec) : null}
            />,
          ]),
        )}
      />

      {providers.length === 0 && (
        <EnvFallbackPrice
          creditsPerCall={settings.searchCreditsPerCall ?? null}
          envConfigured={backend.source === "env"}
        />
      )}
    </ProvidersShell>
  );
}