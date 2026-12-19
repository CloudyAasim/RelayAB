/**
 * tests/unit/docs-spec-check-page.test.ts
 *
 * The admin docs render two files straight out of the repository: the adapter
 * protocol (`docs/模型适配协议/README.md`) and the judge
 * (`scripts/spec-check.ts`). Rendering "from the repo" is the point — the panel
 * must never show a second copy that can drift — but it only works if the file
 * is actually reachable at request time, so the section registry, the read
 * path and the deployment unit that pins the working directory are pinned here.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ADMIN_SECTION_IDS,
  isAdminDocId,
  isKnownDocsPath,
  resolveAdminDocId,
} from "@/lib/docs/sections";

const JUDGE = join(process.cwd(), "scripts", "spec-check.ts");
const DICT = readFileSync(join(process.cwd(), "src", "lib", "i18n", "dict.ts"), "utf8");

describe("admin docs: judge page", () => {
  it("lives in the media chapter, with its old slug resolving there", () => {
    expect(isAdminDocId("spec-check")).toBe(false);
    expect(ADMIN_SECTION_IDS).toContain("media");
    expect(resolveAdminDocId("spec-check")).toBe("media");
  });

  it("is reachable without tripping the unknown-slug redirect in middleware", () => {
    // An unregistered slug would 307 back to the index, so the page would look
    // broken even though the component renders fine.
    expect(isKnownDocsPath("/admin/docs/spec-check")).toBe(true);
    expect(isKnownDocsPath("/admin/docs/spec-check/")).toBe(true);
    expect(isKnownDocsPath("/admin/docs/media")).toBe(true);
    expect(isKnownDocsPath("/admin/docs/not-a-chapter")).toBe(false);
  });

  it("renders beside the protocol in that chapter", () => {
    const content = readFileSync(
      join(process.cwd(), "src", "app", "(admin)", "admin", "docs", "AdminDocsContent.tsx"),
      "utf8",
    );
    const mediaBranch = content.slice(
      content.indexOf('if (section === "media")'),
      content.indexOf('if (section === "search")'),
    );
    expect(mediaBranch).toContain("<ProtocolReference />");
    expect(mediaBranch).toContain("<SpecCheckReference />");
  });

  it("ships the source file with the deployment", () => {
    // The page reads the judge straight off disk, so what has to be guaranteed
    // is that the file is reachable at runtime.
    //
    // This used to be an `outputFileTracingIncludes` entry in next.config.ts,
    // which is how a Vercel function gets the file into its bundle. That
    // deployment model is gone: the self-hosted app runs `next start` from a
    // full checkout, so the file is simply on disk and the binding
    // constraint moves to "the process must start in the repository root".
    // Asserting on the bundler directive here would guard nothing.
    expect(existsSync(JUDGE)).toBe(true);
    expect(existsSync(join(process.cwd(), "docs", "模型适配协议", "README.md"))).toBe(true);

    // The component must resolve the file from the working directory.
    const component = readFileSync(
      join(process.cwd(), "src", "components", "docs", "SpecCheckReference.tsx"),
      "utf8",
    );
    expect(component).toContain("process.cwd()");

    // ...and the unit that starts the app must pin that working directory,
    // or the read above silently resolves against the wrong root.
    const unit = readFileSync(join(process.cwd(), "deploy", "relayab.service"), "utf8");
    expect(unit).toMatch(/^WorkingDirectory=/m);
  });

  it("has a label in both languages", () => {
    for (const key of [
      "admin.docs.nav.media",
      "admin.docs.nav.providers",
      "admin.docs.nav.usage",
      "admin.docs.specCheck.title",
      "admin.docs.specCheck.desc",
      "admin.docs.specCheck.fixtures",
      "admin.docs.specCheck.readonly",
      "admin.docs.specCheck.copyLabel",
      "admin.docs.specCheck.unavailable",
    ]) {
      const count = DICT.match(new RegExp(`"${key.replace(/\./g, "\\.")}"`, "g")) ?? [];
      expect(count.length, `${key} must exist in zh and en`).toBe(2);
    }
  });

  it("renders the file the page claims to render", () => {
    const component = readFileSync(
      join(process.cwd(), "src", "components", "docs", "SpecCheckReference.tsx"),
      "utf8",
    );
    expect(component).toContain("scripts");
    expect(component).toContain("spec-check.ts");
    // No second copy: the component must read the repo file, not embed a string.
    expect(component).not.toContain("MAX_FETCH_MARKERS");
  });

  it("exposes the judge as a standalone command", () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));
    expect(pkg.scripts["spec-check"]).toContain("scripts/spec-check.ts");
  });

  it("links the offline single-file judge", () => {
    // The standalone judge is the one an operator hands to an AI that has never
    // seen the repository, so it must be reachable as a static asset and linked
    // from the docs page.
    const standalone = join(process.cwd(), "public", "spec-check.html");
    expect(existsSync(standalone)).toBe(true);

    const component = readFileSync(
      join(process.cwd(), "src", "components", "docs", "SpecCheckReference.tsx"),
      "utf8",
    );
    expect(component).toContain("/spec-check.html");
    expect(component).toContain("download");

    const page = readFileSync(
      join(process.cwd(), "src", "app", "(admin)", "admin", "docs", "AdminDocsContent.tsx"),
      "utf8",
    );
    expect(page).toContain("/spec-check.html");
  });
});
