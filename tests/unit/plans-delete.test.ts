/**
 * tests/unit/plans-delete.test.ts
 *
 * Deleting a plan takes its keys with it.
 *
 * A plan key can only ever select the plan it names. Once the plan is gone the
 * key is dead — but if the row survived it would still count against the
 * owner's key limit, still appear nowhere (the plans page only lists granted
 * plans), and still be unreachable from the page that could revoke it. The plan
 * and its keys therefore go in one transaction; usage rows are left alone
 * because they record traffic that already happened.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createPlan, deletePlan, getPlanById } from "@/lib/db/plans";
import {
  createApiKey,
  deleteApiKey,
  getApiKeyById,
  listAllApiKeys,
  listApiKeyIdsForUsage,
} from "@/lib/db/keys";
import { recordUsage } from "@/lib/db/usage";
import { planProviderId } from "@/lib/plans/usage";
import { createUser } from "@/lib/db/users";

async function seed() {
  const user = await createUser({ username: "plan-owner", password: "plan-owner-pass" });
  const doomed = await createPlan({
    name: "Doomed",
    baseUrl: "https://api.example.com",
    apiKey: "vendor-key-doomed",
  });
  const keeper = await createPlan({
    name: "Keeper",
    baseUrl: "https://api2.example.com",
    apiKey: "vendor-key-keeper",
  });
  const doomedKey = await createApiKey({ userId: user.id, label: "doomed key", planId: doomed.id });
  const keeperKey = await createApiKey({ userId: user.id, label: "keeper key", planId: keeper.id });
  const ordinary = await createApiKey({ userId: user.id, label: "ordinary key" });
  return { user, doomed, keeper, doomedKey, keeperKey, ordinary };
}

describe("deletePlan", () => {
  beforeEach(() => {
    __resetDbForTest();
  });

  it("removes the plan's keys and nothing else", async () => {
    const { doomed, doomedKey, keeperKey, ordinary } = await seed();

    expect((await listAllApiKeys()).length).toBe(3);
    expect(await deletePlan(doomed.id)).toBe(true);

    expect(await getPlanById(doomed.id)).toBeNull();
    expect(await getApiKeyById(doomedKey.key.id)).toBeNull();
    // The other plan's key and the ordinary key are untouched.
    expect(await getApiKeyById(keeperKey.key.id)).not.toBeNull();
    expect(await getApiKeyById(ordinary.key.id)).not.toBeNull();
    expect((await listAllApiKeys()).length).toBe(2);
  });

  it("keeps plan traffic out of relay usage after the key is deleted", async () => {
    const { user, doomedKey } = await seed();
    await recordUsage({
      apiKeyId: doomedKey.key.id,
      userId: user.id,
      providerId: planProviderId("plan-x"),
      model: "m",
      upstreamModel: "m",
      promptTokens: 5,
      completionTokens: 3,
      creditsUsed: 0,
      status: "success",
    });

    // While the key exists, the plan_id subquery excludes it.
    expect(await listApiKeyIdsForUsage(user.id)).not.toContain(doomedKey.key.id);

    // After the key row is gone, the exclusion must still hold — otherwise the
    // plan's vendor traffic reappears as relay usage.
    await deleteApiKey(doomedKey.key.id);
    expect(await listApiKeyIdsForUsage(user.id)).not.toContain(doomedKey.key.id);
  });

  it("reports false for a plan that does not exist", async () => {
    expect(await deletePlan("no-such-plan")).toBe(false);
  });
});
