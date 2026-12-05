import { defineConfig, devices } from "@playwright/test";
import { localSupabaseDatabaseUrl } from "./test/helpers/local-database";

const baseURL = "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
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
    command: "npm run dev",
    port: 3000,
    reuseExistingServer: !process.env.CI,
    // The flows seed the local database, so the server must read that one whatever DATABASE_URL the shell holds.
    env: { DATABASE_URL: localSupabaseDatabaseUrl },
  },
});
