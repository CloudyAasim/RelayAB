/**
 * tests/unit/plans-forward.test.ts
 *
 * The two things this change is about:
 *
 *  1. A plan is selected by the **key**, not by the URL — the address a client
 *     is given is the deployment's ordinary `/v1`, and the path it sends is
 *     forwarded to the plan's `baseUrl` unchanged.
 *  2. Quota is read from the vendor and tolerated across the field sets MiniMax
 *     has already shipped (percent plans and count plans), degrading to `null`
 *     rather than to zero when the shape is unknown.
 */
import { describe, it, expect } from "vitest";
import { publicPathOf } from "@/lib/plans/forward";
import { parseMiniMaxRemains } from "@/lib/plans/quota";

describe("publicPathOf", () => {
  it("strips the internal /api prefix the rewrite adds", () => {
    expect(publicPathOf(new Request("https://relay.test/api/v1/messages"))).toBe("/v1/messages");
    expect(publicPathOf(new Request("https://relay.test/api/anthropic/v1/messages"))).toBe(
      "/anthropic/v1/messages",
    );
  });

  it("leaves a path that already is public alone", () => {
    expect(publicPathOf(new Request("https://relay.test/v1/chat/completions"))).toBe(
      "/v1/chat/completions",
    );
  });

  it("keeps a vendor path the relay has no route for", () => {
    expect(publicPathOf(new Request("https://relay.test/api/v1/t2a_v2"))).toBe("/v1/t2a_v2");
  });
});

describe("parseMiniMaxRemains", () => {
  it("reads the time-plan shape", () => {
    const windows = parseMiniMaxRemains({
      model_remains: [
        {
          model_name: "general",
          current_interval_remaining_percent: 87,
          current_weekly_remaining_percent: 42,
          end_time: "2026-11-30T18:00:00Z",
          weekly_end_time: "2026-12-06T00:00:00Z",
        },
      ],
      base_resp: { status_code: 0 },
    });
    expect(windows).toEqual([
      {
        model: "general",
        intervalPercent: 87,
        weeklyPercent: 42,
        intervalRemaining: undefined,
        intervalTotal: undefined,
        weeklyRemaining: undefined,
        weeklyTotal: undefined,
        intervalResetsAt: "2026-11-30T18:00:00.000Z",
        weeklyResetsAt: "2026-12-06T00:00:00.000Z",
      },
    ]);
  });

  it("reads the count-plan shape, where the counts are what is LEFT", () => {
    const [w] = parseMiniMaxRemains({
      model_remains: [
        {
          model_name: "video",
          current_interval_usage_count: 120,
          current_interval_total_count: 400,
          current_weekly_usage_count: 900,
          current_weekly_total_count: 2000,
        },
      ],
    })!;
    expect(w.intervalRemaining).toBe(120);
    expect(w.intervalTotal).toBe(400);
    expect(w.weeklyRemaining).toBe(900);
  });

  it("returns null for a body it does not recognise, rather than an empty list", () => {
    // An empty list would render as "no quota left"; null lets the page show
    // the vendor's own body instead.
    expect(parseMiniMaxRemains({ error: "nope" })).toBeNull();
    expect(parseMiniMaxRemains("not json")).toBeNull();
    expect(parseMiniMaxRemains(null)).toBeNull();
  });

  it("skips entries without a model name instead of emitting a blank row", () => {
    const windows = parseMiniMaxRemains({
      model_remains: [{ current_interval_remaining_percent: 50 }, { model_name: "general" }],
    });
    expect(windows).toHaveLength(1);
    expect(windows![0].model).toBe("general");
  });
});
