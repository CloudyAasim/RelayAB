/**
 * app/(admin)/admin/search/page.tsx
 *
 * The search backends, one row each.
 *
 * ## The list is the whole page
 *
 * There used to be a "运行状态" card below it: whether search was on, which
 * backend served it, what it cost, and a feature-wide switch. Every one of
 * those facts is already in the list — the row that is serving says so, the
 * row says what it costs, and a row that is switched off is not serving — and
 * the switch beside the list was a second source of truth for the same fact.
 * Two sources of truth for one state is how a panel comes to say "on" while
 * the endpoint refuses.
 *
 * So: **the rows are the switch.** Search is on when at least one enabled row
 * can answer, and off when they are all disabled. The only thing that is not
 * a row is the environment fallback — the `SEARXNG_URL` / `TAVILY_API_KEY` /
 * `BRAVE_SEARCH_API_KEY` path a deployment uses before it has any row — and
 * its price is editable in the empty state, because that is the only moment
 * the fallback is the thing being used.
 */
import { redirect } from "next/navigation";
import { Search } from "lucide-react";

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
import { Card } from "@/components/ui/Card";
import { Table, THead, TBody, TR, TH, TD, EmptyState } from "@/components/ui/Table";
import { StatusTag } from "@/components/shared/StatusTag";
import { Badge } from "@/components/ui/Badge";
import { ProvidersShell } from "@/components/admin/ProvidersShell";
import { ProviderWorkspace } from "@/components/shared/ProviderWorkspace";
import { ProviderDetailFrame } from "@/components/shared/ProviderDetailFrame";
import { getT } from "@/lib/i18n/server";
import { CreateSearchProviderButton } from "./CreateSearchProviderButton";
import { SearchProviderActions } from "./SearchProviderActions";
import { EnvFallbackPrice } from "./EnvFallbackPrice";

export const dynamic = "force-dynamic";

/**
 * The built-in templates, as the form needs them.
 *
 * Plain documents, not code: the form can import one, edit it and save it
 * back, and a deployment can then carry a vendor this build has never heard of.
 */
const TEMPLATE_OPTIONS = SEARCH_TEMPLATES.map((template) => ({
  id: template.id,
  name: template.name,
  description: template.description,
  spec: template.spec,
}));

function kindLabel(t: (key: string) => string, kind: PublicSearchProvider["kind"]): string {
  return t(`admin.searchProviders.kinds.${kind}`);
}

/**
 * How a stored spec compares to the template it came from.
 *
 * The interesting case is "differs": the template moved and the stored copy did
 * not. The paths are in the tooltip, because a badge that says "3 differences"
 * without saying where is a badge nobody acts on.
 */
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
  // The resolver's own answer, computed from the rows this page already read:
  // two reads of the same table can disagree, and a badge that points at a
  // different row than the one in the list is worse than no badge.
  const backend = await activeSearchBackendInfo(process.env, records);
  const providers = records.map(toPublicSearchProvider);

  /**
   * Why each row cannot answer, when it cannot.
   *
   * The panel used to show every enabled row in green, including the ones
   * that could never answer — a row with no key, or one whose key no longer
   * decrypts. They were skipped in silence, so the row the operator was
   * looking at was not the row that served, and nothing on the page said so.
   */
  const usability = new Map(providers.map((p) => [p.id, searchServiceUsability(records.find((r) => r.id === p.id)!)]));
  const unusable = new Map(
    providers
      .map((p) => [p.id, usability.get(p.id)?.reason ?? null] as const)
      .filter(([, reason]) => Boolean(reason)),
  );
  /** The services that can answer, which is what a client can ask for. */
  const services = searchServices(records);
  /**
   * The service the operator marked as the default.
   *
   * Read from the settings rather than from the resolver, because the settings
   * are what the mark *is* — the resolver only answers with it.
   */
  const defaultServiceId = settings.searchDefaultServiceId ?? null;

  return (
    <ProvidersShell
      active="search"
          >
      {/*
        The one thing the table cannot say on its own.

        A deployment whose service cannot answer looks, in the list, like a
        deployment with several healthy services — every row green, one of
        them marked as the one that answers. And the requests are failing.
        So the failure is said out loud, here, above the list.
      */}
      {backend.unusableReason && services.length === 0 && (
        <div className="mb-4 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {t("admin.searchProviders.notWorking", { reason: backend.unusableReason })}
        </div>
      )}

      {/* `padded={false}` like the users table: the header band is a surface
          of its own, and a gutter around it makes the list look like a box
          floating inside the card. The empty state carries its own padding. */}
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
            <ProviderDetailFrame
              key={p.id}
              name={p.name}
              status={
                <StatusTag tone={p.enabled ? "success" : "neutral"}>
                  {p.enabled ? t("dashboard.status.enabled") : t("dashboard.status.disabled")}
                </StatusTag>
              }
              actions={<SearchProviderActions
                      provider={p}
                      templates={TEMPLATE_OPTIONS}
                      isDefault={defaultServiceId === p.serviceId}
                    />}
              addressLabel={t("admin.searchProviders.baseUrl")}
              address={p.baseUrl}
              keyLabel={t("admin.providers.ws.key")}
              keyConfigured={p.hasApiKey}
              keyConfiguredText={t("admin.providers.ws.keyConfigured")}
              keyMissingText={t("admin.providers.ws.keyMissing")}
            >
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">{t("admin.searchProviders.serviceId")}</p>
                <code className="block break-all rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{p.serviceId || "—"}</code>
                <p className="text-xs font-medium text-muted-foreground">{t("admin.searchProviders.kind")}</p>
                <Badge tone="neutral">{kindLabel(t, p.kind)}</Badge>
                <p className="text-xs font-medium text-muted-foreground">{t("admin.searchProviders.creditsPerCall")}</p>
                <span className="font-mono text-xs tabular-nums text-foreground">{p.creditsPerCall}</span>
                <p className="text-xs font-medium text-muted-foreground">{t("admin.searchProviders.spec")}</p>
                {p.spec ? (
                  <SpecBadge drift={specDrift(p.spec)} t={t} />
                ) : (
                  <Badge tone="danger">{t("admin.searchProviders.missingSpec")}</Badge>
                )}
              </div>
            </ProviderDetailFrame>,
          ]),
        )}
      />

      {providers.length === 0 && (
        <EnvFallbackPrice
          creditsPerCall={settings.searchCreditsPerCall ?? null}
          // The resolver's own answer, not a re-read of the environment: the
          // fallback is in use exactly when it says so.
          envConfigured={backend.source === "env"}
        />
      )}
    </ProvidersShell>
  );
}
