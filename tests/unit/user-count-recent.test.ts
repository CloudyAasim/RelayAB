/**
 * tests/unit/user-count-recent.test.ts
 *
 * The overview's two user figures come from dedicated queries, not a slice of
 * a username-ordered page: COUNT(*) is the true total even past one page, and
 * the recent pane reads the newest accounts by created_at DESC.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { __resetDbForTest, run } from "@/lib/db/sqlite";
import { createUser, countUsers, listRecentUsers } from "@/lib/db/users";

beforeEach(() => {
  __resetDbForTest();
});

async function seed(username: string, createdAt: string) {
  const u = await createUser({ username, password: "correct horse battery", displayName: username });
  run("UPDATE users SET created_at = ? WHERE id = ?", [createdAt, u!.id]);
  return u!;
}

describe("countUsers", () => {
  it("is zero on an empty deployment", async () => {
    expect(await countUsers()).toBe(0);
  });

  it("counts every account, not a page of them", async () => {
    await seed("aaa", "2026-01-01T00:00:00.000Z");
    await seed("bbb", "2026-01-02T00:00:00.000Z");
    await seed("ccc", "2026-01-03T00:00:00.000Z");
    expect(await countUsers()).toBe(3);
  });
});

describe("listRecentUsers", () => {
  it("returns the newest accounts by creation time, bounded", async () => {
    await seed("old", "2026-01-01T00:00:00.000Z");
    await seed("mid", "2026-02-01T00:00:00.000Z");
    await seed("new", "2026-03-01T00:00:00.000Z");
    const recent = await listRecentUsers(2);
    expect(recent.map((u) => u.username)).toEqual(["new", "mid"]);
  });

  it("is empty when there are no accounts", async () => {
    expect(await listRecentUsers(5)).toEqual([]);
  });
});