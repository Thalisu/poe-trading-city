import { defineConfig, devices } from "@playwright/test";
import { localE2eDatabaseUrl } from "./test/helpers/local-database";

const baseURL = "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "pnpm dev",
    // An answer from `/` rather than an open port: `next dev` listens before it compiles the page, and on a busy machine
    // that first compile outlasted the flows' 30 s timeout.
    url: baseURL,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
    // The flows seed the E2E database, so the server must read that one whatever DATABASE_URL the shell holds.
    env: { NODE_ENV: "development", DATABASE_URL: localE2eDatabaseUrl },
  },
});
