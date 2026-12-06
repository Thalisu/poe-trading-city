// @vitest-environment node
import { join } from "node:path";
import { expect, test } from "vitest";

import { plantTree, runGateCli, runGateProcess } from "@/test/helpers/gate-cli";

const allowedTypes = [
  "feat",
  "fix",
  "docs",
  "build",
  "chore",
  "refactor",
  "test",
  "ci",
  "perf",
];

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

const runGateOnTitle = (title: string, run = runGateCli) => {
  const tree = plantTree({
    "event.json": `${JSON.stringify({ pull_request: { title } }, null, 2)}\n`,
  });
  return run({
    id: "pr-title",
    tree,
    env: { GITHUB_EVENT_PATH: join(tree, "event.json") },
  });
};

const runPrTitleGate = async (title: string) => {
  const { code, lines } = await runGateOnTitle(title);
  return { title, code, lastLine: lines.at(-1) };
};

test("passes and exits 0 for a Conventional Commit title of each allowed type, with and without a scope", async () => {
  const results = await Promise.all(validTitles.map(runPrTitleGate));

  expect(results).toEqual(
    validTitles.map((title) => ({
      title,
      code: 0,
      lastLine: "PR title gate PASSED",
    })),
  );
}, 60_000);

test("fails and exits 1 for a title that is not type(scope): description with an allowed type, quoting the title, the expected form and the allowed types", async () => {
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
}, 60_000);

test("run as `pnpm gate pr-title`, exits with the gate's own code and prints its verdict as the last stdout line", async () => {
  const [passing, failing] = await Promise.all(
    ["feat: add login page", "Add login page"].map((title) =>
      runGateOnTitle(title, runGateProcess),
    ),
  );

  expect([
    { code: passing.code, lastLine: passing.lines.at(-1) },
    { code: failing.code, lastLine: failing.lines.at(-1) },
  ]).toEqual([
    { code: 0, lastLine: "PR title gate PASSED" },
    {
      code: 1,
      lastLine: expect.stringMatching(/^PR title gate FAILED: /),
    },
  ]);
}, 60_000);

const cannotRunPrefix = "PR title gate COULD NOT RUN: ";

test("cannot run and exits 2, never passing, when no pull request title can be read from GITHUB_EVENT_PATH, naming what is missing", async () => {
  const tree = plantTree({
    "not-json.json": "not json",
    "empty-object.json": "{}\n",
    "no-title.json": `${JSON.stringify({ pull_request: {} })}\n`,
    "numeric-title.json": `${JSON.stringify({ pull_request: { title: 42 } })}\n`,
  });
  const at = (name: string) => join(tree, name);
  const cases: { name: string; env: Record<string, string>; cause: unknown }[] =
    [
      { name: "unset", env: {}, cause: "GITHUB_EVENT_PATH is not set" },
      {
        name: "empty",
        env: { GITHUB_EVENT_PATH: "" },
        cause: "GITHUB_EVENT_PATH is not set",
      },
      {
        name: "missing file",
        env: { GITHUB_EVENT_PATH: at("absent.json") },
        cause: expect.stringContaining(at("absent.json")),
      },
      {
        name: "not JSON",
        env: { GITHUB_EVENT_PATH: at("not-json.json") },
        cause: expect.stringContaining(at("not-json.json")),
      },
      ...["empty-object.json", "no-title.json", "numeric-title.json"].map(
        (file) => ({
          name: file,
          env: { GITHUB_EVENT_PATH: at(file) },
          cause: `${at(file)} carries no pull_request.title`,
        }),
      ),
    ];

  const results = await Promise.all(
    cases.map(async ({ name, env }) => {
      const { code, lines } = await runGateCli({ id: "pr-title", tree, env });
      const lastLine = lines.at(-1) ?? "";
      return {
        name,
        code,
        cause: lastLine.startsWith(cannotRunPrefix)
          ? lastLine.slice(cannotRunPrefix.length)
          : { lastLineWithoutPrefix: lastLine },
        passedLines: lines.filter((line) => line.includes("PASSED")),
      };
    }),
  );

  expect(results).toEqual(
    cases.map(({ name, cause }) => ({ name, code: 2, cause, passedLines: [] })),
  );
}, 60_000);
