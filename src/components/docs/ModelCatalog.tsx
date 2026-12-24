"use client";

/**
 * src/app/(user)/dashboard/docs/ModelCatalog.tsx
 *
 * The live model list on the user-facing docs page.
 *
 * Client-side because it needs to be searchable: a deployment with fifteen
 * models is already past the point where scrolling works, and the one thing a
 * user came to this page for is finding the right model id to paste into a
 * request. The filter runs on data already fetched once — the catalogue
 * itself is server-rendered and read live, so nothing here can show a model
 * that the gateway would not actually serve.
 */
import { useMemo, useState } from "react";
import { Pin } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { useT } from "@/components/i18n/I18nProvider";
import { thinkingShape, type ThinkingShape } from "@/lib/docs/thinking";
import type { CatalogModel } from "@/lib/docs/catalog";
import { AnnouncementMarkdown } from "@/components/announcements/AnnouncementMarkdown";
import {
  LevelChip,
  noticeSurfaceClass,
} from "@/components/announcements/level";
import type { PublicAnnouncement } from "@/lib/announcements/types";
import { cn, formatDate } from "@/lib/utils";

interface Props {
  models: CatalogModel[];
  providers: Array<{ name: string; enabled: boolean; modelCount: number }>;
  searchServices?: Array<{
    id: string;
    name: string;
    kind: string;
    creditsPerCall: number;
  }>;
  otherProviders?: Array<{
    id: string;
    name: string;
    localModel: string;
    localType: string;
  }>;
  plans?: Array<{ id: string; name: string; kind: string }>;
  site: { name: string; description: string; supportContact: string };
  publicUrl: string;
  /**
   * The notice this deployment is running right now, if any.
   *
   * A separate prop rather than a field of `site`: `site` is the operator's
   * naming and support text, which is set once, while this is a row that comes
   * and goes. It is the newest active announcement — the docs page shows one,
   * not a feed, the same way the banner does.
   */
  announcement?: PublicAnnouncement | null;
}

function fmt(n: number | null): string {
  if (n === null) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 2)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return String(n);
}

/**
 * One half of a token rate, in the units it is stored in.
 *
 * The stored number *is* credits per 1M tokens, so it is printed as-is. Dividing
 * by a million again — the token-count formatter's idiom, which is right for a
 * count and wrong for a rate — turned a configured 250 into "0.0003 / 1M".
 *
 * 0 means "not priced", which is a different fact from "free" and is rendered
 * as a dash. A free *cache* is the exception and is printed as 0, because that
 * one really is an answer.
 */
function cost(n: number | null, dash = "—"): string {
  if (n === null || n === 0) return dash;
  return String(n);
}

/**
 * The words for each shape, spelled as literals on purpose.
 *
 * `scripts/gen-docs-index.cjs` scans this file for `t("…")` and nothing else,
 * so a shape chosen by a lookup table would put strings on the page that the
 * assistant's index of the docs never learns exist — the one reader of this page
 * who is supposed to be able to explain it. The decision itself lives in
 * `src/lib/docs/thinking.ts` where it can be tested by running it.
 */
function reasoningText(
  m: CatalogModel,
  shape: ThinkingShape,
  t: (key: string) => string,
): string {
  if (shape === "levels") return m.reasoningLevels.join(" / ");
  if (shape === "switchOnly") return t("docs.catalog.reasoningSwitchOnly");
  if (shape === "alwaysOn") return t("docs.catalog.reasoningAlwaysOn");
  if (shape === "effortOnly") return t("docs.catalog.reasoningEffortOnly");
  return t("docs.catalog.reasoningNone");
}

type CatalogFilter = "all" | "chat" | "media" | "search" | "other" | "plans";

export function ModelCatalog({
  models,
  providers,
  searchServices = [],
  otherProviders = [],
  plans = [],
  site,
  publicUrl,
  announcement = null,
}: Props) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<CatalogFilter>("all");

  const q = query.trim().toLowerCase();
  const match = (...parts: Array<string | null | undefined>): boolean =>
    !q || parts.some((part) => (part ?? "").toLowerCase().includes(q));

  const filteredModels = useMemo(
    () =>
      models.filter((m) =>
        match(m.id, m.displayName, m.provider, m.note, m.capability, ...m.tags),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [models, q],
  );
  const chatModels = filteredModels.filter((m) => m.kind === "chat" && !m.planId);
  const mediaModels = filteredModels.filter((m) => m.kind === "media");
  const visibleSearch = searchServices.filter((s) => match(s.id, s.name, s.kind));
  const visibleOther = otherProviders.filter((p) =>
    match(p.id, p.name, p.localModel, p.localType),
  );
  const visiblePlans = plans.filter((p) => match(p.id, p.name, p.kind));

  const chatCount = models.filter((m) => m.kind === "chat" && !m.planId).length;
  const mediaCount = models.filter((m) => m.kind === "media").length;

  const show = (key: Exclude<CatalogFilter, "all">) => kind === "all" || kind === key;
  const visibleCount =
    (show("chat") ? chatModels.length : 0) +
    (show("media") ? mediaModels.length : 0) +
    (show("search") ? visibleSearch.length : 0) +
    (show("other") ? visibleOther.length : 0) +
    (show("plans") ? visiblePlans.length : 0);

  const filters: Array<{ key: CatalogFilter; label: string }> = [
    { key: "all", label: t("docs.catalog.all") },
    { key: "chat", label: t("docs.catalog.chat") },
    { key: "media", label: t("docs.catalog.media") },
    { key: "search", label: t("docs.catalog.filterSearch") },
    { key: "other", label: t("docs.catalog.filterOther") },
    { key: "plans", label: t("docs.catalog.filterPlans") },
  ];

  return (
    <div className="space-y-3">
      <Card className="p-3 sm:p-4">
        <CardHeader title={site.name} description={site.description || undefined} />

        {announcement && (
          <div
            className={cn(
              "mb-3 rounded-md p-3 text-sm",
              noticeSurfaceClass(announcement.level),
            )}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">{announcement.title}</span>
              <LevelChip
                level={announcement.level}
                label={t(`announcements.level.${announcement.level}`)}
              />
              {announcement.pinned && (
                <Badge tone="purple">
                  <Pin className="h-3 w-3" aria-hidden="true" />
                  {t("announcements.pinnedBadge")}
                </Badge>
              )}
            </div>
            <AnnouncementMarkdown body={announcement.body} className="mt-1" />
            {announcement.endsAt && (
              <p className="mt-1 text-xs text-muted-foreground">
                {t("announcements.until", { date: formatDate(announcement.endsAt) })}
              </p>
            )}
          </div>
        )}

        <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-muted-foreground">{t("docs.catalog.baseUrl")}</dt>
            <dd className="mt-0.5 break-all font-mono text-xs">{publicUrl}/v1</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("docs.catalog.chatModels")}</dt>
            <dd className="mt-0.5 font-medium">{chatCount}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("docs.catalog.mediaModels")}</dt>
            <dd className="mt-0.5 font-medium">{mediaCount}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("docs.catalog.searchServices")}</dt>
            <dd className="mt-0.5 font-medium">{searchServices.length}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("docs.catalog.otherProviders")}</dt>
            <dd className="mt-0.5 font-medium">{otherProviders.length}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("docs.catalog.plans")}</dt>
            <dd className="mt-0.5 font-medium">{plans.length}</dd>
          </div>
        </dl>
      </Card>

      <Card className="p-3 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Input
              label={t("docs.catalog.search")}
              placeholder={t("docs.catalog.searchPlaceholder")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div
            className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1"
            role="group"
            aria-label={t("docs.catalog.filter")}
          >
            {filters.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setKind(f.key)}
                aria-pressed={kind === f.key}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  kind === f.key
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {t("docs.catalog.count", { n: String(visibleCount) })}
        </p>
      </Card>

      {(["chat", "media"] as const).map((group) => {
        const rows = group === "chat" ? chatModels : mediaModels;
        if (!show(group) || rows.length === 0) return null;
        const isChat = group === "chat";
        return (
          <Card key={group} className="p-3 sm:p-4">
            <CardHeader
              title={isChat ? t("docs.catalog.groupChat") : t("docs.catalog.groupMedia")}
              description={
                isChat ? t("docs.catalog.groupChatDesc") : t("docs.catalog.groupMediaDesc")
              }
            />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">{t("docs.catalog.model")}</th>
                    <th className="py-2 pr-3 font-medium">{t("docs.catalog.providerOf")}</th>
                    {isChat ? (
                      <>
                        <th className="py-2 pr-3 font-medium">{t("docs.catalog.context")}</th>
                        <th className="py-2 pr-3 font-medium">{t("docs.catalog.maxOutput")}</th>
                      </>
                    ) : (
                      <>
                        <th className="py-2 pr-3 font-medium">{t("docs.catalog.kind")}</th>
                        <th className="py-2 pr-3 font-medium">{t("docs.catalog.endpoint")}</th>
                      </>
                    )}
                    {isChat ? (
                      <>
                        <th className="py-2 pr-3 font-medium">
                          {t("docs.catalog.rateIn")}
                          <span className="block text-xs font-normal text-muted-foreground">
                            {t("docs.catalog.perMillion")}
                          </span>
                        </th>
                        <th className="py-2 pr-3 font-medium">
                          {t("docs.catalog.rateOut")}
                          <span className="block text-xs font-normal text-muted-foreground">
                            {t("docs.catalog.perMillion")}
                          </span>
                        </th>
                        <th className="py-2 pr-3 font-medium">
                          {t("docs.catalog.rateCachedRead")}
                          <span className="block text-xs font-normal text-muted-foreground">
                            {t("docs.catalog.perMillion")}
                          </span>
                        </th>
                        <th className="py-2 pr-3 font-medium">
                          {t("docs.catalog.rateCachedWrite")}
                          <span className="block text-xs font-normal text-muted-foreground">
                            {t("docs.catalog.perMillion")}
                          </span>
                        </th>
                      </>
                    ) : (
                      <th className="py-2 pr-3 font-medium">
                        {t("docs.catalog.pricePerItem")}
                        <span className="block text-xs font-normal text-muted-foreground">
                          {t("docs.catalog.perItem")}
                        </span>
                      </th>
                    )}
                    <th className="py-2 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((m) => (
                    <ModelRows key={`${m.kind}:${m.id}`} model={m} isChat={isChat} />
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        );
      })}

      {show("search") && visibleSearch.length > 0 && (
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={t("docs.catalog.searchServices")}
            description={t("docs.catalog.groupSearchDesc")}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">{t("docs.catalog.otherProviderName")}</th>
                  <th className="py-2 pr-3 font-medium">{t("docs.catalog.searchServiceId")}</th>
                  <th className="py-2 pr-3 font-medium">{t("docs.catalog.kind")}</th>
                  <th className="py-2 pr-3 font-medium">{t("docs.catalog.creditsPerCall")}</th>
                </tr>
              </thead>
              <tbody>
                {visibleSearch.map((service) => (
                  <tr key={service.id} className="border-b border-border/60 align-top">
                    <td className="py-2 pr-3 text-xs font-medium text-foreground">
                      {service.name}
                    </td>
                    <td className="py-2 pr-3 font-mono text-xs">{service.id}</td>
                    <td className="py-2 pr-3 text-xs">
                      <Badge tone="neutral">{service.kind}</Badge>
                    </td>
                    <td className="py-2 pr-3 text-xs">{service.creditsPerCall}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {show("other") && visibleOther.length > 0 && (
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={t("docs.catalog.otherProviders")}
            description={t("docs.catalog.groupOtherDesc")}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">{t("docs.catalog.model")}</th>
                  <th className="py-2 pr-3 font-medium">{t("docs.catalog.otherProviderName")}</th>
                  <th className="py-2 pr-3 font-medium">{t("docs.catalog.kind")}</th>
                </tr>
              </thead>
              <tbody>
                {visibleOther.map((provider) => (
                  <tr key={provider.id} className="border-b border-border/60 align-top">
                    <td className="py-2 pr-3">
                      <code className="font-mono text-xs">{provider.localModel}</code>
                    </td>
                    <td className="py-2 pr-3 text-xs">
                      <span className="font-medium text-foreground">{provider.name}</span>
                      <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                        {provider.id}
                      </p>
                    </td>
                    <td className="py-2 pr-3 text-xs">
                      <Badge tone="neutral">
                        {t(`admin.plans.localType.${provider.localType}`)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {show("plans") && visiblePlans.length > 0 && (
        <Card className="p-3 sm:p-4">
          <CardHeader
            title={t("docs.catalog.plans")}
            description={t("docs.catalog.groupPlansDesc")}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">{t("docs.catalog.planName")}</th>
                  <th className="py-2 pr-3 font-medium">{t("docs.catalog.kind")}</th>
                </tr>
              </thead>
              <tbody>
                {visiblePlans.map((plan) => (
                  <tr key={plan.id} className="border-b border-border/60 align-top">
                    <td className="py-2 pr-3 text-xs">
                      <span className="font-medium text-foreground">{plan.name}</span>
                      <p className="mt-0.5 font-mono text-xs text-muted-foreground">{plan.id}</p>
                    </td>
                    <td className="py-2 pr-3 text-xs">
                      <Badge tone="neutral">{t(`admin.plans.kind.${plan.kind}`)}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {visibleCount === 0 && (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          {t("docs.catalog.empty")}
        </Card>
      )}

      <ProviderList providers={providers} />
    </div>
  );
}

/**
 * One model, and the configuration behind it.
 *
 * The detail row is the point. The spec's own `metadata` — which sizes it
 * accepts, which modes, how many reference images — was being loaded on every
 * request and rendered nowhere, so the page answered "which model should I
 * use" with a name and three numbers.
 */
function ModelRows({ model: m, isChat }: { model: CatalogModel; isChat: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);

  const meta = m.meta ?? {};
  const modes = Array.isArray(meta.modes) ? (meta.modes as unknown[]).map(String) : [];
  const sizes = Array.isArray(meta.sizes) ? (meta.sizes as unknown[]).map(String) : [];
  const maxRef = typeof meta.max_reference_images === "number" ? meta.max_reference_images : null;
  // Everything the spec's metadata carries that is not one of the three
  // rendered above. An operator put it there; a reader should be able to see it.
  const rest = Object.entries(meta).filter(
    ([k]) => !["modes", "sizes", "max_reference_images", "edit_mode"].includes(k),
  );

  return (
    <>
      <tr className="border-b border-border/60 align-top">
        <td className="py-2 pr-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <code className="font-mono text-xs">{m.id}</code>
            {m.upstreamId && m.upstreamId !== m.id && (
              <span className="text-xs text-muted-foreground">← {m.upstreamId}</span>
            )}
            {!isChat && m.capability && <Badge tone="purple">{m.capability}</Badge>}
            {m.faces.map((f) => (
              <Badge key={f} tone="neutral">
                {f}
              </Badge>
            ))}
            {m.tags.map((tag) => (
              <Badge key={tag} tone="info">
                {tag}
              </Badge>
            ))}
          </div>
          {m.displayName !== m.id && (
            <p className="mt-0.5 text-xs text-muted-foreground">{m.displayName}</p>
          )}
          {m.note && (
            <p className="mt-1 max-w-prose text-xs leading-relaxed text-muted-foreground">{m.note}</p>
          )}
        </td>
        <td className="py-2 pr-3 text-xs">
          <span className="font-medium text-foreground">{m.source.name}</span>
          {m.source.baseUrl && (
            <p className="mt-0.5 break-all font-mono text-xs text-muted-foreground">
              {m.source.baseUrl}
            </p>
          )}
          {m.source.priority !== null && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t("docs.catalog.priority")}: {m.source.priority}
            </p>
          )}
        </td>
        {isChat ? (
          <>
            <td className="py-2 pr-3 text-xs">{fmt(m.contextLength)}</td>
            <td className="py-2 pr-3 text-xs">{fmt(m.maxOutputTokens)}</td>
          </>
        ) : (
          <>
            <td className="py-2 pr-3 text-xs">{m.capability ?? "—"}</td>
            <td className="py-2 pr-3 font-mono text-xs">{m.source.endpoint ?? "—"}</td>
          </>
        )}
        {isChat ? (
          <>
            <td className="py-2 pr-3 text-xs">{cost(m.inputCost)}</td>
            <td className="py-2 pr-3 text-xs">{cost(m.outputCost)}</td>
            <td className="py-2 pr-3 text-xs">
              {/* Not through `cost()`'s zero rule: 0 here means the cache is
                  free, which is an answer and not an absence. */}
              {m.cachedInputCost === null ? cost(null) : cost(m.cachedInputCost)}
            </td>
            <td className="py-2 pr-3 text-xs">
              {/* A hardcoded dash here would be a column that can never answer.
                  Both cache cells read the configured rate, and both treat an
                  unset rate as the input price — so the dash means "no separate
                  price", not "no data". 0 stays 0: a free cache is an answer. */}
              {m.cacheWriteCost === null ? cost(null) : cost(m.cacheWriteCost)}
            </td>
          </>
        ) : (
          <td className="py-2 pr-3 text-xs">
            {/*
                No division. `pricePerItem` is whole 积分 per item — the same
                number the operator typed in the panel, and the one the media
                billing path multiplies by 1000 on the way into storage.
                Dividing here published 100 积分/张 as 0.100 积分.
              */}
            {m.inputCost !== null
              ? t("docs.catalog.pricePerItemValue", { n: String(m.inputCost) })
              : cost(null)}
          </td>
        )}
        <td className="py-2 text-right">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="rounded px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {t("docs.catalog.detail")} {open ? "▾" : "▸"}
          </button>
        </td>
      </tr>
      {open && (
        <tr className="border-b border-border/60 bg-muted/20">
          <td colSpan={isChat ? 9 : 6} className="px-3 py-2">
            <dl className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <Detail label={t("docs.catalog.base")} value={m.source.baseUrl ?? "—"} mono />
              <Detail
                label={t("docs.catalog.format")}
                value={m.source.upstreamFormat ?? "—"}
                mono
              />
              <Detail label={t("docs.catalog.endpoint")} value={m.source.endpoint ?? "—"} mono />
              <Detail label={t("docs.catalog.upstream")} value={m.upstreamId ?? "—"} mono />
              <Detail label={t("docs.catalog.context")} value={fmt(m.contextLength)} />
              <Detail label={t("docs.catalog.maxOutput")} value={fmt(m.maxOutputTokens)} />
              {/*
                  Stated, not inferred — and stated honestly. A model with no
                  gear-shifted levels shows which of the three reasons applies,
                  rather than an empty cell that reads like a rendering failure
                  and never a default list, which would be a claim about the
                  model that nobody on this page can check.
                */}
              <Detail
                label={t("docs.catalog.reasoningLevels")}
                value={reasoningText(m, thinkingShape(m), t)}
                mono
              />
              {/*
                  The other axis, and it fails on its own: a model can have
                  levels and still be impossible to switch off. Rendered only
                  when declared, so it says nothing about models nobody has
                  described — the row above is where "unknown" belongs.
                */}
              {m.thinkingSwitchSupported !== null && (
                <Detail
                  label={t("docs.catalog.thinkingSwitch")}
                  value={
                    m.thinkingSwitchSupported
                      ? t("docs.catalog.thinkingSwitchYes")
                      : t("docs.catalog.thinkingSwitchNo")
                  }
                />
              )}
              {m.source.priority !== null && (
                <Detail label={t("docs.catalog.priority")} value={String(m.source.priority)} />
              )}
              {modes.length > 0 && (
                <Detail label={t("docs.catalog.modes")} value={modes.join(" / ")} />
              )}
              {maxRef !== null && (
                <Detail label={t("docs.catalog.maxReference")} value={String(maxRef)} />
              )}
              {sizes.length > 0 && (
                <Detail label={t("docs.catalog.sizes")} value={sizes.join("  ")} mono />
              )}
              {rest.map(([k, v]) => (
                <Detail
                  key={k}
                  label={k}
                  value={typeof v === "object" ? JSON.stringify(v) : String(v)}
                />
              ))}
            </dl>
            {modes.length === 0 && sizes.length === 0 && rest.length === 0 && (
              <p className="text-xs text-muted-foreground">{t("docs.catalog.detailEmpty")}</p>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function Detail({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={`break-all ${mono ? "font-mono" : ""}`}>{value}</dd>
    </div>
  );
}

/**
 * The providers, split by what they serve.
 *
 * "MiniMax" appears in both lists in most deployments, which is the whole
 * reason a single undifferentiated list of names was not enough.
 */
function ProviderList({
  providers,
}: {
  providers: Array<{ name: string; enabled: boolean; modelCount: number; kind?: "chat" | "media" }>;
}) {
  const t = useT();
  const groups: Array<{ kind: "chat" | "media"; rows: typeof providers }> = [
    { kind: "chat", rows: providers.filter((p) => p.kind !== "media") },
    { kind: "media", rows: providers.filter((p) => p.kind === "media") },
  ];

  return (
    <Card className="p-3 sm:p-4">
      <h3 className="text-sm font-medium text-foreground">{t("docs.catalog.providerGroup")}</h3>
      {groups.map((g) => {
        if (g.rows.length === 0) return null;
        return (
          <div key={g.kind} className="mt-3 first:mt-2">
            <p className="text-xs text-muted-foreground">
              {g.kind === "chat" ? t("docs.catalog.groupChat") : t("docs.catalog.groupMedia")}
            </p>
            <ul className="mt-1.5 space-y-1.5 text-sm text-muted-foreground">
              {g.rows.map((p) => (
                <li key={`${g.kind}:${p.name}`} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground">{p.name}</span>
                  <Badge tone={p.enabled ? "success" : "slate"}>
                    {p.enabled ? t("docs.catalog.enabled") : t("docs.catalog.disabled")}
                  </Badge>
                  <span className="text-xs">{t("docs.catalog.modelCount", { n: p.modelCount })}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </Card>
  );
}
