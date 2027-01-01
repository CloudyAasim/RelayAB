/**
 * vitest.config.ts
 *
 * Test runner configuration for RelayAB.
 * - Uses the Node environment (faster startup than jsdom).
 * - Path alias `@/*` mirrors tsconfig.json so tests can import from
 *   `@/lib/...` like production code does.
 */
import { defineConfig } from "vitest/config";
import { resolve } from "path";

export default defineConfig({
  // Next.js compiles JSX with the automatic runtime; the test transform has to
  // match it or rendering a `.tsx` component from a test throws
  // "React is not defined" (those files don't import React themselves).
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    globals: true,
    // Several integration tests deliberately hammer the bootstrap path with
    // concurrent calls while bcrypt runs at work factor 12 (on purpose, to
    // match production). Under parallel file execution that comfortably
    // exceeds the 5s default, so give the suite headroom.
    testTimeout: 20000,
    hookTimeout: 20000,
    setupFiles: ["./tests/setup.ts"],
    include: [
      "tests/unit/**/*.test.ts",
      "tests/unit/**/*.test.tsx",
      "tests/integration/**/*.test.ts",
    ],
    exclude: ["tests/e2e/**", "node_modules/**", ".next/**"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json"],
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/__mocks__/**",
        "src/app/**/page.tsx",
        "src/app/**/layout.tsx",
      ],
    },
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "./src"),
      "@tests": resolve(__dirname, "./tests"),
      // `revalidateTag()` requires a Next.js request context and throws in
      // tests; see tests/mocks/next-cache.ts.
      "next/cache": resolve(__dirname, "./tests/mocks/next-cache.ts"),
      // `node:sqlite` is a Node builtin (>= 22.5) that this Vite major predates:
      // it strips the `node:` prefix and looks for an npm package called
      // `sqlite`, failing every test file with "Failed to load url sqlite".
      // Neither `ssr.external` nor `server.deps.external` helps — Vite resolves
      // the specifier before those lists are consulted — so point it at a
      // loader that fetches the builtin through createRequire at runtime.
      // The production build externalises the module instead; see the webpack
      // block in next.config.ts.
      "node:sqlite": resolve(__dirname, "./tests/mocks/node-sqlite.ts"),
    },
  },
});
