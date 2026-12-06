// @vitest-environment node
import { expect, test } from "vitest";

import playwrightConfig from "@/playwright.config";

// Playwright merges webServer.env over the environment of the process that launched it.
test("starts the E2E dev server under NODE_ENV=development whatever NODE_ENV launched Playwright", () => {
  const servers = [playwrightConfig.webServer ?? []].flat();

  expect(servers.map((server) => server.env?.NODE_ENV)).toEqual(
    servers.map(() => "development"),
  );
  expect(servers.length).toBeGreaterThan(0);
});
