import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { listUsers } from "@/lib/db/users";
import { listAllApiKeyIdsForUsage, listAllApiKeys } from "@/lib/db/keys";
import { listProviders } from "@/lib/db/providers";
import { listRecentUsage } from "@/lib/db/usage";
import { Card, CardHeader, StatCard } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import {
  Table,
  THead,
  TBody,
  TR,
  TH,
  TD,
} from "@/components/ui/Table";
import { formatCredits, formatNumber, formatDate } from "@/lib/utils";
import { timezoneToIana } from "@/lib/timezone";
import { formatUserIdentity } from "@/lib/user-identity";
import { getT } from "@/lib/i18n/server";
import { SectionPageLayout } from "@/components/layouts";
import { sumAllTimeCached } from "@/lib/usage/load";
import type { UsageSummary } from "@/lib/usage/report";
import {
  Users,
  KeyRound,
  Server,
  Activity,
  Coins,
  TrendingUp,
} from "lucide-react";

/** Rows each table reserves. Data never changes it — see the note on the pair. */
const RECENT_USERS = 5;
const RECENT_REQUESTS = 5;

export default async function AdminOverviewPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "admin") redirect("/dashboard");

  const timeZone = timezoneToIana(user.timezone);

  const [{ t }, { users }, keys, providers, usageKeyIds] = await Promise.all([
    getT(),
    listUsers({ limit: 200 }),
    listAllApiKeys({ excludePlanKeys: true }),
    listProviders(),
    // Spending is read over every id the money passed through, deleted keys
    // included; `keys` stays the management list the key counter is drawn from.
    listAllApiKeyIdsForUsage(),
  ]);

  // Lifetime totals come from the same cached aggregate the usage screen
  // renders, so the overview does not re-read every key on each visit. A
  // failure there is reported on the usage screen; it must not take the whole
  // overview down with it, so the figures fall back to zero.
  const lifetime = await safeLifetime(usageKeyIds);

  const activeKeys = keys.filter((k) => k.enabled).length;
  const hitRate =
    lifetime.cacheReportedPromptTokens > 0
      ? Math.round((lifetime.cachedPromptTokens / lifetime.cacheReportedPromptTokens) * 100)
      : null;

  const recentUsers = [...users]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, RECENT_USERS);

  // Recent requests. `billingMode` is carried through so the mode column can
  // tell an estimated row (the stream ended before an upstream usage frame
  // arrived) from a measured one.
  const recentUsage = await listRecentUsage(usageKeyIds, { limit: RECENT_REQUESTS });
  // Recent-usage rows reference an account by id. The unique username is the
  // label: it is what tells two accounts apart when display names collide.
  const userLabelById = new Map(
    users.map((u) => [u.id, formatUserIdentity(u.username, u.displayName)]),
  );

  // Quiet numbers for the usage card. They are what is known about the same
  // totals, not a second report — no chart, no table, four lines.
  const notes: { label: string; value: string; hint: string }[] = [
    {
      label: t("admin.overview.usageCache"),
      value: hitRate === null ? "—" : `${hitRate}%`,
      hint:
        hitRate === null
          ? t("admin.overview.usageCacheUnreported")
          : t("admin.overview.usageCacheHint"),
    },
    {
      label: t("admin.overview.usageTokenSplit"),
      value: `${formatNumber(lifetime.promptTokens)} / ${formatNumber(lifetime.completionTokens)}`,
      hint: t("admin.overview.usageTokenSplitHint"),
    },
    {
      label: t("admin.overview.usageImages"),
      value: formatNumber(lifetime.images),
      hint: t("admin.overview.usageImagesHint"),
    },
  ];

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("admin.overview.title")}</SectionPageLayout.Title>
      {/*
        No description under the title. The tiles below say what this page is —
        用量、用户、密钥 — and saying it twice is the kind of sentence a reader
        stops reading.
      */}
      <SectionPageLayout.Content>
        {/*
          Stat row. `auto-rows-fr` gives all four tiles the tallest one's
          height regardless of the screen width they reflow into.
        */}
        <div className="grid grid-cols-2 auto-rows-fr gap-3 sm:gap-4 lg:grid-cols-4">
          <StatCard
            label={t("admin.stat.users")}
            value={formatNumber(users.length)}
            icon={<Users className="h-4 w-4" />}
            tone="primary"
          />
          <StatCard
            label={t("admin.stat.apiKeys")}
            value={formatNumber(keys.length)}
            icon={<KeyRound className="h-4 w-4" />}
            tone="info"
          />
          <StatCard
            label={t("admin.stat.providers")}
            value={formatNumber(providers.length)}
            icon={<Server className="h-4 w-4" />}
            tone="success"
          />
          <StatCard
            label={t("admin.stat.credits")}
            value={formatCredits(lifetime.creditsUsed)}
            icon={<Coins className="h-4 w-4" />}
            tone="warning"
          />
        </div>

        {/*
          Height is fixed by the row, not by the data.

          These two used to each grow to whatever they held, so the summary
          card stood some 200px shorter than the table beside it, and the
          blank page under it read as a rendering fault. `items-stretch` makes
          the pair share one height on `lg`, and `h-full` carries that height
          into each card. Nothing is pinned in pixels: the table's five rows
          set the height, and the summary card spreads the difference between
          its own blocks instead of leaving a pane of white under them.
        */}
        <div className="mt-6 grid items-stretch gap-6 lg:grid-cols-2">
          <Card className="flex h-full flex-col">
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-muted-foreground" />
                  {t("admin.overview.usage")}
                </span>
              }
            />
            <div className="flex flex-1 flex-col">
              {/* Four across only while the card owns the full width. From
                  `lg` the pair halves it, and four figures in ~300px of card
                  would each be narrow enough for `truncate` to eat the
                  thousands separator — two columns keep them readable. */}
              <dl className="grid grid-cols-2 content-start gap-3 sm:grid-cols-4 lg:grid-cols-2">
                <Figure label={t("admin.overview.usageTotalTokens")} value={formatNumber(lifetime.totalTokens)} />
                <Figure label={t("admin.overview.usageTotalCredits")} value={formatCredits(lifetime.creditsUsed)} />
                <Figure label={t("admin.stat.requests")} value={formatNumber(lifetime.requests)} />
                <Figure
                  label={t("admin.overview.usageActiveKeys")}
                  value={`${activeKeys} / ${keys.length}`}
                />
              </dl>
              {/* The remainder of the card is a short list of what else is
                  known about the same totals: a hit rate, the input/output
                  split, the media count. `mt-auto` parks it at the bottom of
                  whatever height the card beside it sets, so the slack falls
                  between two blocks the reader can see a reason for rather
                  than under the last one as empty card. */}
              <dl className="mt-auto divide-y divide-border border-t border-border">
                {notes.map((note) => (
                  <div key={note.label} className="flex items-baseline gap-3 py-2.5">
                    <dt className="shrink-0 text-xs text-muted-foreground">{note.label}</dt>
                    <dd className="ms-auto flex items-baseline gap-2 text-right">
                      <span className="text-sm font-medium tabular-nums text-foreground">
                        {note.value}
                      </span>
                      <span className="hidden text-xs text-muted-foreground sm:inline">{note.hint}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </Card>

          <Card className="flex h-full flex-col">
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-muted-foreground" />
                  {t("admin.overview.recentUsers")}
                </span>
              }
            />
            {/* Both tables reserve the same row count, so the pair shares one
                height on `lg`: five rows filled or not, each as tall as a
                filled one. */}
            <Table bare className="flex flex-1 flex-col">
              <THead>
                <TR>
                  <TH className="whitespace-nowrap">{t("admin.users.create.username")}</TH>
                  <TH className="whitespace-nowrap">{t("admin.users.create.role")}</TH>
                  <TH className="whitespace-nowrap">{t("dashboard.table.time")}</TH>
                </TR>
              </THead>
              <TBody>
                {Array.from({ length: RECENT_USERS }, (_, i) => {
                  const u = recentUsers[i];
                  if (!u) {
                    return (
                      <TR key={`empty-${i}`} className="hover:bg-transparent" aria-hidden>
                        <TD>&nbsp;</TD>
                        <TD>&nbsp;</TD>
                        <TD>&nbsp;</TD>
                      </TR>
                    );
                  }
                  return (
                    <TR key={u.id}>
                      <TD className="whitespace-nowrap">
                        <span className="font-medium">{u.username}</span>
                        <span className="text-muted-foreground"> · {u.displayName}</span>
                      </TD>
                      <TD className="whitespace-nowrap">
                        <Badge tone={u.role === "admin" ? "primary" : "neutral"}>
                          {u.role === "admin"
                            ? t("admin.users.role.admin")
                            : t("admin.users.role.user")}
                        </Badge>
                      </TD>
                      <TD className="whitespace-nowrap text-muted-foreground">
                        {formatDate(u.createdAt, timeZone)}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </Card>
        </div>

        {/* Recent requests, under the pair rather than beside it: the pair is
            a fixed-height block, and a second table inside it would have made
            each card grow with its own data again. The billing mode lives
            here as a column — the tooltip that used to explain it is a
            tooltip on this header. */}
        <Card className="mt-6 flex flex-col">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-muted-foreground" />
                {t("admin.overview.recentUsage")}
              </span>
            }
          />
          <Table bare>
            <THead>
              <TR>
                <TH className="whitespace-nowrap">{t("dashboard.table.time")}</TH>
                {/* The identity waits for `sm`: on a phone the time, the model
                    and the billing mode are what the operator came to read. */}
                <TH className="hidden sm:table-cell whitespace-nowrap">{t("admin.keys.create.user")}</TH>
                {/* 「模型」, not 「模型名称与映射」. A usage row shows the
                    client-visible model name; the upstream name is what the
                    rate table keys on, and the catalog is where the two
                    belong side by side. */}
                <TH className="whitespace-nowrap">{t("admin.overview.recentUsageModel")}</TH>
                <TH className="whitespace-nowrap text-right">{t("admin.overview.recentUsageTokens")}</TH>
                <TH className="whitespace-nowrap text-right">{t("admin.overview.recentUsageCredits")}</TH>
                <TH className="whitespace-nowrap" title={t("admin.overview.recentUsageDesc")}>
                  {t("admin.overview.billingMode")}
                </TH>
              </TR>
            </THead>
            <TBody>
              {/* `font-mono text-xs` on the reserved row as well, so an empty
                  row is the same height as a filled one. */}
              {Array.from({ length: RECENT_REQUESTS }, (_, i) => {
                const row = recentUsage[i];
                if (!row) {
                  return (
                    <TR
                      key={`empty-${i}`}
                      className="font-mono text-xs hover:bg-transparent"
                      aria-hidden
                    >
                      <TD className="whitespace-nowrap">&nbsp;</TD>
                      <TD className="hidden sm:table-cell whitespace-nowrap">&nbsp;</TD>
                      <TD className="whitespace-nowrap">&nbsp;</TD>
                      <TD className="whitespace-nowrap">&nbsp;</TD>
                      <TD className="whitespace-nowrap">&nbsp;</TD>
                      <TD className="whitespace-nowrap">&nbsp;</TD>
                    </TR>
                  );
                }
                return (
                  <TR key={row.id}>
                    <TD className="whitespace-nowrap text-muted-foreground">
                      {formatDate(row.createdAt, timeZone)}
                    </TD>
                    {/* An identity, not prose: 「admin（管理员）」 broken into
                        「admin（管理」/「员）」 is one account's name cut in two. */}
                    <TD className="hidden sm:table-cell font-mono text-xs whitespace-nowrap">
                      {userLabelById.get(row.userId) ?? row.userId}
                    </TD>
                    {/* An identifier, not prose: 「MiniMax-M3.1-Flash」 broken
                        into three fragments is not a model name any more. */}
                    <TD className="font-mono text-xs whitespace-nowrap">{row.model}</TD>
                    <TD className="whitespace-nowrap text-right">
                      {row.status === "success" ? formatNumber(row.totalTokens) : "—"}
                    </TD>
                    <TD className="whitespace-nowrap text-right">
                      {row.status === "success" ? formatCredits(row.creditsUsed) : "—"}
                    </TD>
                    <TD className="whitespace-nowrap">
                      {row.status !== "success" ? (
                        <Badge tone="danger">{t("admin.overview.billingFailed")}</Badge>
                      ) : row.billingMode === "estimated" ? (
                        <Badge tone="warning">{t("admin.overview.billingEstimated")}</Badge>
                      ) : (
                        <Badge tone="neutral">{t("admin.overview.billingMeasured")}</Badge>
                      )}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </Card>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  );
}

/**
 * One lifetime total, with the name above it.
 *
 * Labels sit above rather than beside the figure, so four of them fit two to
 * a phone row and stand one beside the other on a desktop.
 */
function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate text-xl font-semibold tabular-nums tracking-tight text-foreground sm:text-2xl">
        {value}
      </dd>
    </div>
  );
}

const EMPTY_USAGE: UsageSummary = {
  requests: 0,
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  creditsUsed: 0,
  images: 0,
  cachedPromptTokens: 0,
  cacheReportedPromptTokens: 0,
  cacheReportedRequests: 0,
};

/**
 * The cached lifetime aggregate, or zeroes if it could not be read.
 *
 * The usage screen is where a failing aggregate is reported. Here it only
 * feeds a few numbers, and a throw would turn the whole overview — users,
 * keys, providers — into an error page over a figure that is already 0 on a
 * fresh deployment.
 */
async function safeLifetime(usageKeyIds: readonly string[]): Promise<UsageSummary> {
  try {
    return await sumAllTimeCached(usageKeyIds);
  } catch {
    return EMPTY_USAGE;
  }
}
