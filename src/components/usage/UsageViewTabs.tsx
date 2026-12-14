import {
  UsageFilterField,
  UsageSegment,
  UsageSegmentGroup,
} from "@/components/usage/UsageFilterControls";

interface Option {
  value: string;
  label: string;
}

interface Props {
  basePath: string;
  /** Query params to preserve (range/from/to/userId…). */
  params: Record<string, string | undefined>;
  /** Param this control drives (e.g. "dimension" or "metric"). */
  param: string;
  active: string;
  label: string;
  options: Option[];
}

/**
 * Segmented control rendered as plain links, so switching the view is a normal
 * navigation (and can be prefetched) without shipping client JS.
 */
export function UsageViewTabs({
  basePath,
  params,
  param,
  active,
  label,
  options,
}: Props) {
  const hrefFor = (value: string) => {
    const query = new URLSearchParams();
    for (const [key, val] of Object.entries({ ...params, [param]: value })) {
      if (val) query.set(key, val);
    }
    const qs = query.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  return (
    <UsageFilterField label={label}>
      <UsageSegmentGroup>
        {options.map((option) => (
          <UsageSegment
            key={option.value}
            href={hrefFor(option.value)}
            active={active === option.value}
          >
            {option.label}
          </UsageSegment>
        ))}
      </UsageSegmentGroup>
    </UsageFilterField>
  );
}
