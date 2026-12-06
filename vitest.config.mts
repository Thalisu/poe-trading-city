import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";

// V8 reports the offsets of the code it ran, and c8 applies them to the file on disk: a module Vite transformed
// (its imports rewritten) is reported at shifted offsets that credit unrelated lines. The CI scripts run on native
// Node, so under c8 they load natively and land at their real lines, the offsets a `pnpm gate` child process
// reports. Only under c8: Stryker finds the tests of a mutated file in Vite's module graph, which an externalized
// module never enters.
const nativeUnderCoverage = process.env.NODE_V8_COVERAGE
  ? [/\/scripts\/ci\//]
  : [];

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    // The database-backed test files share one local database and empty its tables before each test; Stryker's
    // concurrent test runner processes each get a database of their own instead (test/helpers/local-database.ts).
    fileParallelism: false,
    globalSetup: ["test/unit-database.global-setup.ts"],
    environment: "jsdom",
    setupFiles: ["test/v8-coverage.setup.ts"],
    server: { deps: { external: nativeUnderCoverage } },
    include: ["**/*.test.{ts,tsx}"],
    exclude: [
      "node_modules/**",
      ".next/**",
      "e2e/**",
      ".claude/**",
      ".stryker-tmp/**",
    ],
  },
});
