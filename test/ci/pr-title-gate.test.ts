// @vitest-environment node
import { join } from "node:path";
import { expect, test } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

const allowedTypes = ["feat", "fix", "docs", "build", "chore", "refactor", "test", "ci", "perf"];

const validTitles = allowedTypes.flatMap((type) => [
  `${type}: add login page`,
  `${type}(auth): keep the session`,
]);

const invalidTitles = [
  "Add login page",
  "feature: add login",
  "Feat: add login",
  "feat!: add login",
  "feat(): add login",
  "feat(a(b)): add login",
  "feat add login",
  "feat:add login",
  "feat:  add login",
  "feat: ",
  "",
  " feat: add login",
  "feat: x\n::error::injected",
];

const runGateOnTitle = (title: string) => {
  const tree = plantTree({
    "event.json": `${JSON.stringify({ pull_request: { title } }, null, 2)}\n`,
  });
  return runGateCli({
    id: "pr-title",
    tree,
    env: { GITHUB_EVENT_PATH: join(tree, "event.json") },
  });
};

const runPrTitleGate = async (title: string) => {
  const { code, lines } = await runGateOnTitle(title);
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

test(
  "fails and exits 1 for a title that is not type(scope): description with an allowed type, quoting the title, the expected form and the allowed types",
  async () => {
    const results = await Promise.all(
      invalidTitles.map(async (title) => {
        const { code, lines } = await runGateOnTitle(title);
        return {
          title,
          code,
          lastLine: lines.at(-1),
          errorAnnotations: lines.filter((line) => line.startsWith("::error")),
          violationCounts: lines.filter((line) => /violations? in/.test(line)),
        };
      }),
    );

    expect(results).toEqual(
      invalidTitles.map((title) => ({
        title,
        code: 1,
        lastLine: `PR title gate FAILED: ${JSON.stringify(title)} is not type(scope): description, with type one of ${allowedTypes.join(", ")}`,
        errorAnnotations: [],
        violationCounts: [],
      })),
    );
  },
  60_000,
);
