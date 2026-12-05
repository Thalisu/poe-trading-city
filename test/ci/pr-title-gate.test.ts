// @vitest-environment node
import { join } from "node:path";
import { expect, test } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

const allowedTypes = ["feat", "fix", "docs", "build", "chore", "refactor", "test", "ci", "perf"];

const validTitles = allowedTypes.flatMap((type) => [
  `${type}: add login page`,
  `${type}(auth): keep the session`,
]);

const runPrTitleGate = async (title: string) => {
  const tree = plantTree({
    "event.json": `${JSON.stringify({ pull_request: { title } }, null, 2)}\n`,
  });
  const { code, lines } = await runGateCli({
    id: "pr-title",
    tree,
    env: { GITHUB_EVENT_PATH: join(tree, "event.json") },
  });
  return { title, code, lastLine: lines.at(-1) };
};

test(
  "passes and exits 0 for a Conventional Commit title of each allowed type, with and without a scope",
  async () => {
    const results = await Promise.all(validTitles.map(runPrTitleGate));

    expect(results).toEqual(
      validTitles.map((title) => ({ title, code: 0, lastLine: "PR title gate PASSED" })),
    );
  },
  60_000,
);
