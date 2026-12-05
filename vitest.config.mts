import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    // The database-backed test files share one local database and empty its tables before each test.
    fileParallelism: false,
    environment: "jsdom",
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["node_modules/**", ".next/**", "e2e/**"],
    // Store-backed test files empty and fill the one local database, so files run one at a time.
    fileParallelism: false,
  },
});
