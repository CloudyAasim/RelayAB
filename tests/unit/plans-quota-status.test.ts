import { describe, it, expect } from "vitest";
import { parseMiniMaxRemains, PLAN_STATUS_NOT_INCLUDED } from "@/lib/plans/quota";

/**
 * The real body a Token Plan Plus answers with. Kept verbatim (trimmed to the
 * fields that matter): it is the shape this module exists to interpret
 * correctly, and the bug it fixes — a `100%` video bar on a plan that has no
 * video allowance — was only visible against a real response.
 */
const TOKEN_PLAN_PLUS = {
  model_remains: [
    {
      start_time: 1796022000000,
      end_time: 1796040000000,
      remains_time: 16068551,
      current_interval_total_count: 0,
      current_interval_usage_count: 0,
      model_name: "general",
      current_weekly_total_count: 0,
      current_weekly_usage_count: 0,
      weekly_start_time: 1795968000000,
      weekly_end_time: 1796572800000,
      weekly_remains_time: 548868551,
      current_interval_status: 1,
      current_interval_remaining_percent: 100,
      current_weekly_status: 1,
      current_weekly_remaining_percent: 99,
    },
    {
      start_time: 1795968000000,
      end_time: 1796054400000,
      remains_time: 30468551,
      current_interval_total_count: 0,
      current_interval_usage_count: 0,
      model_name: "video",
      current_weekly_total_count: 0,
      current_weekly_usage_count: 0,
      weekly_start_time: 1795968000000,
      weekly_end_time: 1796572800000,
      weekly_remains_time: 548868551,
      current_interval_status: 3,
      current_interval_remaining_percent: 100,
      current_weekly_status: 3,
      current_weekly_remaining_percent: 100,
    },
  ],
  base_resp: { status_code: 0, status_msg: "success" },
};

describe("parseMiniMaxRemains — status 3 means 'not in this plan'", () => {
  it("marks an excluded model as not included in either window", () => {
    const windows = parseMiniMaxRemains(TOKEN_PLAN_PLUS)!;
    const video = windows.find((w) => w.model === "video")!;
    expect(video.intervalIncluded).toBe(false);
    expect(video.weeklyIncluded).toBe(false);
    // The vendor still says 100; it is the page's job not to believe it, and
    // these fields are what let it know.
    expect(video.intervalPercent).toBe(100);
  });

  it("leaves an included model included", () => {
    const general = parseMiniMaxRemains(TOKEN_PLAN_PLUS)!.find((w) => w.model === "general")!;
    expect(general.intervalIncluded).toBe(true);
    expect(general.weeklyIncluded).toBe(true);
    expect(general.intervalPercent).toBe(100);
    expect(general.weeklyPercent).toBe(99);
  });

  it("does not treat 0/0 as exclusion — a time plan reports 0/0 on models it has", () => {
    const general = parseMiniMaxRemains(TOKEN_PLAN_PLUS)!.find((w) => w.model === "general")!;
    expect(general.intervalTotal).toBe(0);
    expect(general.intervalIncluded).toBe(true);
  });

  it("exposes the status constant the vendor documents", () => {
    expect(PLAN_STATUS_NOT_INCLUDED).toBe(3);
  });

  it("says nothing when the vendor sends no status", () => {
    const [w] = parseMiniMaxRemains({
      model_remains: [{ model_name: "general", current_interval_remaining_percent: 42 }],
    })!;
    expect(w.intervalIncluded).toBeUndefined();
    expect(w.intervalPercent).toBe(42);
  });
});
