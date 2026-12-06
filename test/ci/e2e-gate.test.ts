// @vitest-environment node
import { execFileSync } from "node:child_process";
import {
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";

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

const listRepositoryFlows = (env: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), "e2e-list-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const reportFile = join(dir, "report.json");
  const inherited = { ...process.env };
  delete inherited.CI;
  execFileSync(
    atRepositoryRoot("node_modules/.bin/playwright"),
    ["test", "--pass-with-no-tests", "--reporter=json", "--list"],
    {
      cwd: atRepositoryRoot(""),
      env: { ...inherited, ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: reportFile },
      stdio: "ignore",
    },
  );
  return JSON.parse(readFileSync(reportFile, "utf8")) as {
    errors: unknown[];
    suites: { file: string; specs: unknown[] }[];
  };
};

// The full run of the repository's flows is the CI `e2e` job's `pnpm gate e2e`, which has the browser, database and
// server they need; `--list` loads the same config and flows the gate runs without launching any of them.
test.each<{ runner: string; env: Record<string, string> }>([
  { runner: "a maintainer's shell", env: {} },
  { runner: "CI", env: { CI: "true" } },
])(
  "loads every E2E flow of the repository's own Playwright setup the gate runs, with no load error, from $runner",
  ({ env }) => {
    const flowFiles = globSync("**/*.spec.ts", {
      cwd: atRepositoryRoot("e2e"),
    }).sort();

    const report = listRepositoryFlows(env);

    expect({
      errors: report.errors,
      loaded: report.suites
        .filter((suite) => suite.specs.length > 0)
        .map((suite) => suite.file)
        .sort(),
    }).toEqual({ errors: [], loaded: flowFiles });
    expect(flowFiles).not.toEqual([]);
  },
  120_000,
);
