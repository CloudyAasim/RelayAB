/**
 * tests/unit/host-routing.test.ts
 *
 * The panel/API split, as a decision table.
 *
 * Every case here is a request that must not cross the boundary once the two
 * domains are separate: the console opening model calls, the API host opening
 * a sign-in page, or an unlisted hostname reaching either.
 */
import { describe, it, expect } from "vitest";
import {
  classifyHost,
  pathAllowedOn,
  hostnameOf,
  hostnameOfUrl,
  isPublicApiPath,
  isSharedPath,
  pathAllowed,
  splitConfigured,
  type HostMap,
} from "@/lib/host-routing";

const MAP: HostMap = {
  apiHost: "api.example.com",
  consoleHost: "platform.example.com",
};

describe("hostname extraction", () => {
  it("drops the port, the case and the root dot", () => {
    expect(hostnameOf("API.Example.com:443")).toBe("api.example.com");
    expect(hostnameOf("api.example.com.")).toBe("api.example.com");
    expect(hostnameOf("  api.example.com  ")).toBe("api.example.com");
  });

  it("keeps a bracketed IPv6 literal intact", () => {
    expect(hostnameOf("[::1]:8080")).toBe("[::1]");
  });

  it("reads the host from a configured base URL", () => {
    expect(hostnameOfUrl("https://api.example.com/")).toBe("api.example.com");
    expect(hostnameOfUrl("https://platform.example.com:8443/x")).toBe("platform.example.com");
    expect(hostnameOfUrl("not a url")).toBe("");
    expect(hostnameOfUrl(undefined)).toBe("");
  });
});

describe("path classification", () => {
  it("treats the client-visible API prefixes as the public API", () => {
    for (const path of ["/v1", "/v1/models", "/anthropic/v1/messages", "/v1beta/models/x"]) {
      expect(isPublicApiPath(path), path).toBe(true);
    }
  });

  it("does not mistake a longer segment for a prefix", () => {
    expect(isPublicApiPath("/v10/models")).toBe(false);
    expect(isPublicApiPath("/v1beta2/models")).toBe(false);
    expect(isPublicApiPath("/anthropics/v1/messages")).toBe(false);
  });

  it("keeps the build's own assets and the health probe common to both", () => {
    for (const path of ["/_next/static/chunk.js", "/_next/image", "/healthz", "/favicon.ico"]) {
      expect(isSharedPath(path), path).toBe(true);
    }
  });

  it("does not treat page-data routes as assets", () => {
    // /_next/data/<build>/... carries page props; it belongs to the console.
    expect(isSharedPath("/_next/data/build-1/dashboard.json")).toBe(false);
    expect(isPublicApiPath("/_next/data/build-1/dashboard.json")).toBe(false);
  });

  it("treats Next's internal API spelling as the public API too", () => {
    // The console once reached model calls through /api/anthropic/... because
    // only the pretty prefix was blocked. Both spellings are API traffic.
    for (const path of ["/api/v1/chat/completions", "/api/anthropic/v1/messages", "/api/v1beta/models/x"]) {
      expect(isPublicApiPath(path), path).toBe(true);
    }
  });
});

describe("surface decision", () => {
  it("requires both hosts before the split is on", () => {
    expect(splitConfigured(MAP)).toBe(true);
    expect(splitConfigured({ apiHost: "api.example.com", consoleHost: "" })).toBe(false);
    expect(splitConfigured({ apiHost: "", consoleHost: "platform.example.com" })).toBe(false);
  });

  it("names exactly the two configured hosts", () => {
    expect(classifyHost("api.example.com", MAP)).toBe("api");
    expect(classifyHost("platform.example.com:443", MAP)).toBe("console");
    expect(classifyHost("something.example.com", MAP)).toBe("unknown");
    expect(classifyHost("", MAP)).toBe("unknown");
  });

  it("lets the API host answer only the public API", () => {
    expect(pathAllowed("api", "/v1/messages")).toBe(true);
    expect(pathAllowed("api", "/anthropic/v1/messages")).toBe(true);
    expect(pathAllowed("api", "/healthz")).toBe(true);
    expect(pathAllowed("api", "/")).toBe(false);
    expect(pathAllowed("api", "/login")).toBe(false);
    expect(pathAllowed("api", "/dashboard")).toBe(false);
    expect(pathAllowed("api", "/api/admin/settings")).toBe(false);
  });

  it("keeps the public API off the console host", () => {
    expect(pathAllowed("console", "/v1/messages")).toBe(false);
    expect(pathAllowed("console", "/anthropic/v1/messages")).toBe(false);
    expect(pathAllowed("console", "/v1beta/models/x")).toBe(false);
    // The internal spelling must be refused too — this was the live bypass.
    expect(pathAllowed("console", "/api/v1/chat/completions")).toBe(false);
    expect(pathAllowed("console", "/api/anthropic/v1/messages")).toBe(false);
    expect(pathAllowed("console", "/api/v1beta/models/x")).toBe(false);
    // The console's own routes stay: they are how the panel works.
    expect(pathAllowed("console", "/login")).toBe(true);
    expect(pathAllowed("console", "/dashboard/plans")).toBe(true);
    expect(pathAllowed("console", "/api/user/keys")).toBe(true);
    expect(pathAllowed("console", "/_next/static/chunk.js")).toBe(true);
  });

  it("gates the encoded spelling the router will decode", () => {
    // The console once reached the API through /api/%76%31/... because only the
    // raw path was checked. The decoded path is what Next dispatches on.
    expect(
      pathAllowedOn("console", "/api/%76%31/chat/completions", "/api/v1/chat/completions"),
    ).toBe(false);
    expect(
      pathAllowedOn("console", "/api/%61nthropic/v1/messages", "/api/anthropic/v1/messages"),
    ).toBe(false);
    // On the API host an encoded API path is still the API.
    expect(pathAllowedOn("api", "/api/%76%31/models", "/api/v1/models")).toBe(true);
    // Plain paths behave as before.
    expect(pathAllowedOn("console", "/login", "/login")).toBe(true);
    expect(pathAllowedOn("api", "/v1/models", "/v1/models")).toBe(true);
  });

  it("classifies declared plan hosts as the API surface", () => {
    const withPlans = { ...MAP, extraApiHosts: ["agent.example.com"] };
    expect(classifyHost("agent.example.com", withPlans)).toBe("api");
    expect(classifyHost("agent.example.com", MAP)).toBe("unknown");
  });

  it("refuses an unlisted host", () => {
    expect(pathAllowed("unknown", "/")).toBe(false);
    expect(pathAllowed("unknown", "/v1/messages")).toBe(false);
    expect(pathAllowed("unknown", "/login")).toBe(false);
    // Assets and the health probe stay reachable so an internal liveness check
    // that carries a container-local hostname keeps working. They are build
    // artifacts and a status line, not either surface's content.
    expect(pathAllowed("unknown", "/_next/static/chunk.js")).toBe(true);
    expect(pathAllowed("unknown", "/healthz")).toBe(true);
    expect(pathAllowed("unknown", "/_next/data/build-1/x.json")).toBe(false);
  });
});
