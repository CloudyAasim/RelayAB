import Link from "next/link";
import { cn } from "@/lib/utils";

interface Option {
  value: string;
  label: string;
}

type Billing = "usage" | "plan";
type Scope = "all" | "key" | "model";

interface Props {
  basePath: string;
  /** Non-scope params to preserve (range, metric, group). */
  params: Record<string, string | undefined>;
  /** Which ledger to chart. Omitted means the ordinary relay-credit ledger. */
  billing?: Billing;
  scope: Scope;
  keyId?: string;
  model?: string;
  keys: Option[];
  models: Option[];
  labels: {
    scope: string;
    all: string;
    key: string;
    model: string;
    /**
     * Only the admin page has the plan ledger. Omitting either tier label hides
     * the two-tier layout entirely rather than showing users a ledger whose
     * data is not theirs to read.
     */
    usage?: string;
    plan?: string;
    keyPlaceholder: string;
    modelPlaceholder: string;
    apply: string;
  };
}

/**
 * "统计范围" control: one radio set of six choices — two ledgers (pay-as-you-go,
 * plans) times three scopes (everything, one key, one model). Tabs are plain
 * links; the entity picker is a GET form, so both work without client JS and
 * produce shareable URLs.
 */
export function UsageScopePicker({
  basePath,
  params,
  billing = "usage",
  scope,
  keyId,
  model,
  keys,
  models,
  labels,
}: Props) {
  const hrefFor = (next: Record<string, string | undefined>) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...params, ...next })) {
      if (value) query.set(key, value);
    }
    const qs = query.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  const scopeTabs: Array<{ value: Scope; label: string }> = [
    { value: "all", label: labels.all },
    { value: "key", label: labels.key },
    { value: "model", label: labels.model },
  ];

  const tiers: Array<{ value: Billing; label: string }> =
    labels.usage && labels.plan
      ? [
          { value: "usage", label: labels.usage },
          { value: "plan", label: labels.plan },
        ]
      : [];

  const hrefForTab = (tier: Billing, next: Scope) => {
    // Switching ledgers starts from "everything" in the new ledger rather than
    // carrying an id that belongs to the other one.
    const base = {
      billing: tier === "plan" ? "plan" : undefined,
      scope: next,
      keyId: undefined as string | undefined,
      model: undefined as string | undefined,
      // Plan usage is not billed by this relay, so credits are always zero
      // there; the page would fall back anyway, but the link should not lie.
      metric: tier === "plan" && params.metric === "credits" ? "tokens" : params.metric,
    };
    if (next === "key") {
      base.keyId = tier === billing && keyId ? keyId : keys[0]?.value;
    } else if (next === "model") {
      base.model = tier === billing && model ? model : models[0]?.value;
    }
    return hrefFor(base);
  };

  const tierTabs = (tier: Billing) => (
    <div className="flex flex-wrap">
      {scopeTabs.map((tab) => {
        const active = tier === billing && tab.value === scope;
        return (
          <Link
            key={tab.value}
            href={hrefForTab(tier, tab.value)}
            aria-current={active ? "true" : undefined}
            className={cn(
              "rounded px-2.5 py-1 text-xs transition-colors",
              active
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );

  const entityOptions = scope === "key" ? keys : models;
  const entityName = scope === "key" ? "keyId" : "model";
  const entityValue = scope === "key" ? keyId : model;
  const placeholder = scope === "key" ? labels.keyPlaceholder : labels.modelPlaceholder;

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3">
      <span className="text-xs text-muted-foreground">{labels.scope}</span>
      {tiers.length > 0 ? (
        <div className="inline-flex min-h-8 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md border border-border p-0.5">
          {/*
            The two ledgers sit side by side, not stacked: they are two readings
            of the same picker, and the label in front of each one already says
            which is which. The label used to be a fixed 14-unit column, which
            only earned its keep while the rows were stacked.
          */}
          {tiers.map((tier) => (
            <div key={tier.value} className="flex items-center gap-1">
              <span className="shrink-0 pl-1.5 text-xs text-muted-foreground">{tier.label}</span>
              {tierTabs(tier.value)}
            </div>
          ))}
        </div>
      ) : (
        <div className="inline-flex min-h-8 flex-wrap items-center rounded-md border border-border p-0.5">
          {tierTabs(billing)}
        </div>
      )}

      {scope !== "all" && (
        <form method="get" action={basePath} className="flex flex-wrap items-center gap-2">
          {Object.entries(params).map(([key, value]) =>
            value ? <input key={key} type="hidden" name={key} value={value} /> : null,
          )}
          <input type="hidden" name="scope" value={scope} />
          {billing === "plan" && <input type="hidden" name="billing" value="plan" />}
          <select
            name={entityName}
            defaultValue={entityValue ?? ""}
            className="h-8 max-w-[16rem] rounded-md border border-input bg-background px-2 text-xs text-foreground"
          >
            {!entityValue && <option value="">{placeholder}</option>}
            {entityOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="h-8 rounded-md bg-secondary px-3 text-xs font-medium text-secondary-foreground transition-colors hover:bg-secondary/80"
          >
            {labels.apply}
          </button>
        </form>
      )}
    </div>
  );
}
