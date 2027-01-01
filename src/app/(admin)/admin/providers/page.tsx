import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listProviders } from "@/lib/db/providers";
import { SURFACES } from "@/lib/protocol/text-specs";
import {
  isBetaProtocolMode,
  routesOf,
  type SurfaceRoute,
  type SurfaceRoutes,
} from "@/lib/protocol/surface-routes";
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
import { Badge } from "@/components/ui/Badge";
import { CreateProviderButton } from "./CreateProviderButton";
import { ProviderActions } from "./ProviderActions";
import { getT } from "@/lib/i18n/server";
import type { Provider } from "@/lib/db/types";

/**
 * What this provider answers, in one column.
 *
 * The table used to show `kind` — the value a row was *typed* as — beside a
 * pair of format badges. After the two modes, `kind` is not the routing truth:
 * a row saved as `openai` with the OpenAI side switched off served nothing on
 * OpenAI while the table said "openai". A list that can state a falsehood is
 * worse than a list that says less.
 *
 * **The column answers the live configuration's question, in that mode's own
 * words.** The three modes are different questions and not the same list:
 *
 *  - Preset and passthrough ask *which client interfaces answer, and how* —
 *    the route table row by row. They show one badge per served interface: not
 *    served is left out, passed through says so, and routed says which dialect
 *    it is rewritten into.
 *  - Custom keeps the same list and marks the interfaces a rule is written
 *    for — unchanged, because a rule is addressed to an interface by name.
 *
 * **The list comes from the route table, not from the face flags.** The flags
 * are the table's summary — one dialect for three interfaces — and the summary
 * cannot say the thing that matters now: a Gemini vendor whose own endpoint
 * takes the request as it arrived is not "translated to Gemini", and a badge
 * that says so would be wrong rather than merely old.
 *
 * The branch follows `protocolMode`, not `textSpecs`, because a provider in
 * preset or passthrough still holds every rule it was given, and the column
 * would then be describing the database rather than the traffic.
 *
 * The labels arrive as props. This file is a server component — it reads the
 * session and the providers — so it cannot reach for a client-side translation
 * hook to get them, and a cell defined here that tried would fail the build on
 * the client/server boundary rather than on anything to do with translation.
 */
function InterfaceCell({
  routes,
  textSpecs,
  mode,
  labels,
}: {
  routes: SurfaceRoutes;
  textSpecs: string[];
  mode: "preset" | "custom" | "passthrough";
  labels: {
    none: string;
    hasRule: string;
    /** The four client interfaces, by their short names. */
    chat: string;
    responses: string;
    anthropic: string;
    gemini: string;
    /** How an interface is answered. */
    passthrough: string;
    routedTo: (dialect: string) => string;
  };
}) {
  /** The short name of each client interface, in the order the editor lists them. */
  const surfaceLabel: Record<string, string> = {
    "openai-chat": labels.chat,
    "openai-responses": labels.responses,
    "anthropic-messages": labels.anthropic,
    "gemini-generate": labels.gemini,
  };

  /** The interfaces this provider answers, and how it answers each one. */
  const served = SURFACES.map((surface) => ({ surface, route: routes[surface.id] })).filter(
    (entry) => entry.route.kind !== "unsupported",
  );
  if (served.length === 0) {
    return <Badge tone="warning">{labels.none}</Badge>;
  }

  const hasRule = (protocol: string) =>
    textSpecs.some((raw) => {
      try {
        return (JSON.parse(raw) as { protocol?: string }).protocol === protocol;
      } catch {
        return false;
      }
    });

  const advanced = mode === "custom";

  /**
   * How one interface is answered, in the words the route table uses.
   *
   * Only a routed interface says anything. Passing the request through
   * unchanged is the default and the common case: three badges that each end
   * in 「原样透传」 spend most of their ink repeating one word three times, and
   * a badge that repeats the norm reads as noise rather than as information.
   * The word is still there — in the tooltip — so nothing is lost, and the
   * badge that does carry a suffix is the one that differs.
   */
  const answerOf = (route: SurfaceRoute): string =>
    route.kind === "route" ? labels.routedTo(route.dialect) : "";

  /**
   * Simple's answer, in simple's own words: the client interfaces it answers.
   *
   * The badges are the route table's own rows, so the column says the same
   * thing the form does — which is the whole reason it exists.
   */
  if (!advanced) {
    return (
      <div>
        <div className="flex flex-wrap items-center gap-1">
          {served.map(({ surface, route }) => (
            <Badge
              key={surface.id}
              tone="info"
              title={route.kind === "passthrough" ? labels.passthrough : undefined}
            >
              {surfaceLabel[surface.id]}
              {answerOf(route) && (
                <span className="ml-1 opacity-70">· {answerOf(route)}</span>
              )}
            </Badge>
          ))}
        </div>
      </div>
    );
  }

  /**
   * Advanced's answer: the same interfaces, each marked when a rule is written
   * for it.
   *
   * An interface with no rule gets nothing — "no policy" is the default state,
   * and marking it would make every provider look configured.
   */
  const ruleMark = (protocol: string) =>
    hasRule(protocol) ? (
      <span className="ml-1 opacity-70">· {labels.hasRule}</span>
    ) : null;

  return (
    <div className="flex flex-wrap items-center gap-1">
      {served.map(({ surface, route }) => (
        <Badge
          key={surface.id}
          tone="info"
          title={route.kind === "passthrough" ? labels.passthrough : undefined}
        >
          {surfaceLabel[surface.id]}
          {answerOf(route) && (
            <span className="ml-1 opacity-70">· {answerOf(route)}</span>
          )}
          {ruleMark(surface.id)}
        </Badge>
      ))}
    </div>
  );
}
import { ProvidersShell } from "@/components/admin/ProvidersShell";
import { ProviderWorkspace } from "@/components/shared/ProviderWorkspace";
import { ProviderTextDetail } from "./ProviderTextDetail";
import { Server } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function ProvidersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const { t } = await getT();
  const providers = await listProviders();

  return (
    <ProvidersShell
      active="models"
          >
      {/* `padded={false}` like the users table: the header band is a surface
          of its own, and a gutter around it makes the list look like a box
          floating inside the card. The empty state carries its own padding. */}
      <ProviderWorkspace
        items={providers.map((p) => ({
          id: p.id,
          name: p.name,
          enabled: p.enabled,
          meta: isBetaProtocolMode(p.protocolMode) ? t("admin.providers.table.modeBeta") : t("admin.providers.table.modePassthrough"),
          icon: "server",
        }))}
        addSlot={<CreateProviderButton />}
        empty={<EmptyState title={t("admin.providers.empty.title")} description={t("admin.providers.empty.description")} />}
        labels={{
          list: t("admin.providers.ws.list"),
          search: t("admin.providers.ws.search"),
          filter: t("admin.providers.ws.filter"),
          all: t("admin.providers.ws.all"),
          enabled: t("dashboard.status.enabled"),
          disabled: t("dashboard.status.disabled"),
          noMatch: t("admin.providers.ws.noMatch"),
          empty: t("admin.providers.empty.title"),
          back: t("admin.providers.ws.back"),
        }}
        details={Object.fromEntries(
          providers.map((p) => [
            p.id,
            <ProviderTextDetail
              key={p.id}
              id={p.id}
              name={p.name}
              enabled={p.enabled}
              baseUrl={p.baseUrl}
              keyConfigured={Boolean(p.encryptedApiKey)}
              mapping={p.modelMapping}
              modelConfigs={p.modelConfigs ?? {}}
              interfaces={
                <InterfaceCell routes={routesOf(p)} textSpecs={p.textSpecs ?? []} mode={p.protocolMode} labels={{ none: t("admin.providers.table.noInterface"), hasRule: t("admin.providers.table.hasRule"), chat: t("admin.providers.format.short.chat"), responses: t("admin.providers.format.short.responses"), anthropic: t("admin.providers.format.short.anthropic"), gemini: t("admin.providers.format.short.gemini"), passthrough: t("admin.providers.table.passthrough"), routedTo: (dialect: string) => t("admin.providers.table.routedTo", { dialect }) }} />
              }
            />,
          ]),
        )}
      />
    </ProvidersShell>
  );
}
