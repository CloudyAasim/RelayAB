/**
 * Gaps found while auditing the assistant: music/translation media tools,
 * site-wide usage for admins, and the media tester's music capability.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { __resetDbForTest } from "@/lib/db/sqlite";
import { createUser } from "@/lib/db/users";
import { toolDefinitions, executeTool } from "@/lib/assistant/tools";
import { toolDescription } from "@/lib/assistant/tool-text";
import { ASSISTANT_MEDIA_CAPABILITIES } from "@/lib/assistant/media-config";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function toolNames(isAdmin: boolean): string[] {
  return toolDefinitions(isAdmin).map((t) => t.function.name);
}

describe("assistant gap tools", () => {
  beforeEach(() => {
    __resetDbForTest();
  });

  it("exposes music, translation and admin site usage tools", () => {
    expect(toolNames(false)).toEqual(expect.arrayContaining(["generate_music", "translate_audio"]));
    expect(toolNames(false)).not.toContain("get_site_usage");
    expect(toolNames(true)).toEqual(expect.arrayContaining(["generate_music", "translate_audio", "get_site_usage"]));
    for (const key of [
      "generate_music",
      "translate_audio",
      "get_site_usage",
      "generate_music.model",
      "translate_audio.audio",
      "get_site_usage.range",
    ]) {
      expect(toolDescription("en", key)).not.toBe(key);
      expect(toolDescription("zh-CN", key)).not.toBe(key);
    }
  });

  it("assistant media capabilities include music and speech translation", () => {
    expect(ASSISTANT_MEDIA_CAPABILITIES).toEqual(
      expect.arrayContaining(["music.generate", "audio.translate"]),
    );
  });

  it("answers admin site usage with an empty ledger", async () => {
    const admin = (await createUser({ username: "usage-admin", password: "pw", role: "admin" }))!;
    const result = await executeTool(
      "get_site_usage",
      JSON.stringify({ range: "7d", limit: 5 }),
      { user: { ...admin, timezone: "shanghai" } } as never,
    );
    expect(result.ok).toBe(true);
    const data = JSON.parse(result.content) as {
      summary: { requests: number; creditsUsed: number };
      topModels: unknown[];
      topUsers: unknown[];
    };
    expect(data.summary.requests).toBe(0);
    expect(data.summary.creditsUsed).toBe(0);
    expect(data.topModels).toEqual([]);
    expect(data.topUsers).toEqual([]);
  });

  it("refuses site usage to non-admins", async () => {
    const user = (await createUser({ username: "usage-user", password: "pw" }))!;
    const result = await executeTool("get_site_usage", "{}", {
      user: { ...user, timezone: "shanghai" },
    } as never);
    expect(result.ok).toBe(false);
  });

  it("the media tester calls the real music endpoint", () => {
    const src = readFileSync(
      join(process.cwd(), "src", "app", "(user)", "dashboard", "models", "MediaTester.tsx"),
      "utf-8",
    );
    expect(src).toContain('"music.generate": "/v1/audio/music"');
    expect(src).not.toContain('"/v1/music/generations"');
  });
});
