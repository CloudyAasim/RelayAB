import { cn } from "@/lib/utils";
import {
  UsageFilterField,
  UsageSegment,
  UsageSegmentGroup,
  filterButton,
  filterSelect,
} from "@/components/usage/UsageFilterControls";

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
 * "统计范围" control: two segmented groups on one line — which ledger to chart,
 * then which slice of it. They used to share a single box with the ledger name
 * spelled out as bare text between chip runs, which left seven pills without a
 * hierarchy and printed "全部 / 指定密钥 / 指定模型" twice. Two boxes and two
 * rows of chips make the two decisions read separately.
 *
 * Tabs are plain links; the entity picker is a GET form, so both work without
 * client JS and produce shareable URLs.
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

  /**
   * A link that changes one decision. An id only survives when both ends of the
   * link are the same ledger, because a key or model from the other ledger does
   * not exist there; the page then falls back to that ledger's first entity.
   */
  const hrefForState = (tier: Billing, next: Scope) => {
    const sameLedger = tier === billing;
    return hrefFor({
      billing: tier === "plan" ? "plan" : undefined,
      scope: next,
      keyId: sameLedger && next === "key" ? keyId : undefined,
      model: sameLedger && next === "model" ? model : undefined,
      // Plan usage is not billed by this relay, so credits are always zero
      // there; the page would fall back anyway, but the link should not lie.
      metric: tier === "plan" && params.metric === "credits" ? "tokens" : params.metric,
    });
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

  const entityOptions = scope === "key" ? keys : models;
  const entityName = scope === "key" ? "keyId" : "model";
  const entityValue = scope === "key" ? keyId : model;
  const placeholder = scope === "key" ? labels.keyPlaceholder : labels.modelPlaceholder;

  return (
    <UsageFilterField label={labels.scope}>
      {tiers.length > 0 && (
        <UsageSegmentGroup>
          {tiers.map((tier) => (
            <UsageSegment
              key={tier.value}
              href={hrefForState(tier.value, scope)}
              active={tier.value === billing}
            >
              {tier.label}
            </UsageSegment>
          ))}
        </UsageSegmentGroup>
      )}

      <UsageSegmentGroup>
        {scopeTabs.map((tab) => (
          <UsageSegment
            key={tab.value}
            href={hrefForState(billing, tab.value)}
            active={tab.value === scope}
          >
            {tab.label}
          </UsageSegment>
        ))}
      </UsageSegmentGroup>

      {scope !== "all" && (
        <form
          method="get"
          action={basePath}
          className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto"
        >
          {Object.entries(params).map(([key, value]) =>
            value ? <input key={key} type="hidden" name={key} value={value} /> : null,
          )}
          <input type="hidden" name="scope" value={scope} />
          {billing === "plan" && <input type="hidden" name="billing" value="plan" />}
          <select
            name={entityName}
            defaultValue={entityValue ?? ""}
            className={cn(filterSelect, "flex-1 sm:flex-none")}
          >
            {!entityValue && <option value="">{placeholder}</option>}
            {entityOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <button type="submit" className={filterButton}>
            {labels.apply}
          </button>
        </form>
      )}
    </UsageFilterField>
  );
}