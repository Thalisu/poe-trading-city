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

test("passes under a line saying there is no E2E flow to run when the tree holds no E2E flow", async () => {
  const tree = plantTree(playwrightProjectWithoutFlows());
  linkRepositoryPlaywright(tree);

  const { code, lines } = await runGateCli({ id: "e2e", tree });

  expect({ code, lastTwoLines: lines.slice(-2) }).toEqual({
    code: 0,
    lastTwoLines: ["no E2E flow to run", "E2E gate PASSED"],
  });
}, 120_000);

test("passes with no annotation when every flow passes", async () => {
  const tree = plantTree({
    ...playwrightProjectWithoutFlows(),
    "e2e/journey.spec.ts": `import { expect, test } from "@playwright/test";

test("a step that holds", () => {
  expect(1).toBe(1);
});

test("another step that holds", () => {
  expect(2).toBe(2);
});
`,
  });
  linkRepositoryPlaywright(tree);

  const { code, lines } = await runGateCli({ id: "e2e", tree });

  expect({
    code,
    annotations: lines.filter((line) => line.startsWith("::error")),
    saysNoFlowToRun: lines.includes("no E2E flow to run"),
    lastLine: lines.at(-1),
  }).toEqual({
    code: 0,
    annotations: [],
    saysNoFlowToRun: false,
    lastLine: "E2E gate PASSED",
  });
}, 120_000);

test("fails with one annotation at the failing flow's spec file and line when a flow fails", async () => {
  const tree = plantTree({
    ...playwrightProjectWithoutFlows(),
    "e2e/journey.spec.ts": `import { expect, test } from "@playwright/test";

test("a step that holds", () => {
  expect(1).toBe(1);
});

test("a step that breaks", () => {
  expect(1).toBe(2);
});
`,
  });
  linkRepositoryPlaywright(tree);

  const { code, lines } = await runGateCli({ id: "e2e", tree });

  const annotations = lines.filter((line) => line.startsWith("::error"));
  expect({ code, annotations, lastLine: lines.at(-1) }).toEqual({
    code: 1,
    annotations: [
      expect.stringMatching(
        /^::error file=e2e\/journey\.spec\.ts,line=7,title=E2E: .+::.+$/,
      ),
    ],
    lastLine: "E2E gate FAILED: 1 violation(s) in 1 file(s)",
  });
}, 120_000);
