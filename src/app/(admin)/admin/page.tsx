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
import {
  Users,
  KeyRound,
  Server,
  Activity,
  Coins,
  TrendingUp,
} from "lucide-react";

/** Rows each panel reserves. Data never changes it — see the note on the pair. */
const RECENT_USERS = 5;
const RECENT_REQUESTS = 8;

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
  // renders, so the overview does not re-read every key on each visit.
  const lifetime = await sumAllTimeCached(usageKeyIds);

  const recentUsers = [...users]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, RECENT_USERS);

  // Recent requests, with the billing mode surfaced. `estimated` means the
  // stream ended before an upstream usage frame arrived, so the tokens were
  // derived from text length rather than measured.
  const recentUsage = await listRecentUsage(usageKeyIds, { limit: RECENT_REQUESTS });
  // Recent-usage rows reference an account by id. Show the unique username
  // first (with the display name as a secondary hint) so an operator can tell
  // two accounts apart even when they share a display name.
  const userLabelById = new Map(
    users.map((u) => [u.id, formatUserIdentity(u.username, u.displayName)]),
  );

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t("admin.overview.title")}</SectionPageLayout.Title>
      {/*
        No description under the title. The tiles below say what this page is —
        用量、用户、密钥 — and saying it twice is the kind of sentence a reader
        stops reading.
      */}
      <SectionPageLayout.Content>
        {/* Stat row. `auto-rows-fr` gives all four tiles the tallest one's
            height regardless of the screen width they reflow into. */}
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
          card stood some 200px shorter than the user table beside it, and the
          blank page under it read as a rendering fault.
          A rule that a panel reserves a stated number of rows, filled or not,
          makes every panel the same height on every visit: `items-stretch`
          makes the pair equal, `h-full` carries that height into each card,
          and the padded rows below keep the two empty states the same size as
          their filled tables.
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
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Metric
                label={t("admin.overview.usageTotalTokens")}
                value={formatNumber(lifetime.totalTokens)}
              />
              <Metric
                label={t("admin.overview.usageTotalCredits")}
                value={formatCredits(lifetime.creditsUsed)}
              />
              <Metric
                label={t("admin.stat.requests")}
                value={formatNumber(lifetime.requests)}
              />
              <Metric
                label={t("admin.overview.usageActiveKeys")}
                value={`${keys.filter((k) => k.enabled).length} / ${keys.length}`}
              />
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
            {/* One row on a phone keeps a username and a display name on one
                line, so the reserved five rows are five rows at every width. */}
            <Table bare>
              <THead>
                <TR>
                  <TH>{t("admin.users.create.username")}</TH>
                  <TH>{t("admin.users.create.role")}</TH>
                  <TH>{t("dashboard.table.time")}</TH>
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
                      <TD>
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

        {/* Recent requests — the only place the billing mode is visible, so an
            operator can tell an estimated row (stream ended without an
            upstream usage frame) from a measured one. Same reservation: the
            table is always eight rows tall. */}
        <Card className="mt-6">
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
                {/* The two quietest columns go first on a narrow screen, the
                    same way the account's own key table does it: seven
                    columns on a phone is a row of crumbs and a sideways
                    scroll, and neither of these is what the operator came
                    to read. */}
                <TH className="hidden sm:table-cell whitespace-nowrap">{t("admin.keys.create.user")}</TH>
                {/* 「模型」, not 「模型名称与映射」. The header had borrowed the
                    docs page's section title, and the docs page really does
                    show a mapping — the catalog is where a name and the
                    upstream name it is sent as belong side by side. This table
                    shows neither: a usage row shows the client-visible model
                    name (`model` is documented as exactly that), and the
                    upstream name is what the rate table keys on. So the
                    header was promising a second thing the column never
                    said — and being four characters wider than the data it
                    sat over, it was also the widest thing in the column on a
                    narrow screen. */}
                <TH className="whitespace-nowrap">{t("admin.overview.recentUsageModel")}</TH>
                {/* 「词元」 and 「积分」, not 「总词元用量」 and 「总积分用量」. */}
                <TH className="whitespace-nowrap text-right">{t("admin.overview.recentUsageTokens")}</TH>
                <TH className="whitespace-nowrap text-right">{t("admin.overview.recentUsageCredits")}</TH>
                <TH className="hidden xl:table-cell whitespace-nowrap text-right">{t("admin.overview.usageCache")}</TH>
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
                      <TD className="hidden xl:table-cell whitespace-nowrap">&nbsp;</TD>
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
                        into 「MiniMax-」/「M3.1-」/「Flash」 is not a model
                        name any more, it is three fragments of one. */}
                    <TD className="font-mono text-xs whitespace-nowrap">{row.model}</TD>
                    <TD className="whitespace-nowrap text-right">
                      {row.status === "success" ? formatNumber(row.totalTokens) : "—"}
                    </TD>
                    <TD className="whitespace-nowrap text-right">
                      {row.status === "success" ? formatCredits(row.creditsUsed) : "—"}
                    </TD>
                    <TD className="hidden xl:table-cell text-right text-xs whitespace-nowrap">
                      {row.cachedPromptTokens || row.cacheWriteTokens ? (
                        <span title={t("admin.overview.usageCacheHint")}>
                          {row.cacheWriteTokens
                            ? `+${formatNumber(row.cacheWriteTokens)} 写 / `
                            : ""}
                          {formatNumber(row.cachedPromptTokens ?? 0)} 读
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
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
 * One figure, with its name above it.
 *
 * These were three bordered boxes in a row — a border inside the card's own
 * border, one line of text in 42 pixels, the name pinned to the far left and
 * the figure to the far right. The name now sits on top of the figure, in the
 * width the figure needs, and nothing is boxed.
 */
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 font-mono text-lg font-medium text-foreground">{value}</div>
    </div>
  );
}