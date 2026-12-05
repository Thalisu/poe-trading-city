// @vitest-environment node
import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";
import { atRepositoryRoot } from "@/test/helpers/repository-root";

/**
 * Gives `tree` the repository's Playwright through links placed inside a node_modules of the tree's own.
 * Linking the whole node_modules instead would let pnpm's pre-run dependency check prune the repository's.
 */
const linkRepositoryPlaywright = (tree: string) => {
  mkdirSync(join(tree, "node_modules", "@playwright"), { recursive: true });
  mkdirSync(join(tree, "node_modules", ".bin"), { recursive: true });
  symlinkSync(
    atRepositoryRoot("node_modules/@playwright/test"),
    join(tree, "node_modules", "@playwright", "test"),
  );
  symlinkSync(
    atRepositoryRoot("node_modules/.bin/playwright"),
    join(tree, "node_modules", ".bin", "playwright"),
  );
};

const playwrightProjectWithoutFlows = () => ({
  "package.json": `${JSON.stringify(
    {
      name: "fixture",
      private: true,
      scripts: { "test:e2e": "playwright test --pass-with-no-tests" },
    },
    null,
    2,
  )}\n`,
  "playwright.config.ts": `import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
});
`,
});

test(
  "passes under a line saying there is no E2E flow to run when the tree holds no E2E flow",
  async () => {
    const tree = plantTree(playwrightProjectWithoutFlows());
    linkRepositoryPlaywright(tree);

    const { code, lines } = await runGateCli({ id: "e2e", tree });

    expect({ code, lastTwoLines: lines.slice(-2) }).toEqual({
      code: 0,
      lastTwoLines: ["no E2E flow to run", "E2E gate PASSED"],
    });
  },
  120_000,
);
