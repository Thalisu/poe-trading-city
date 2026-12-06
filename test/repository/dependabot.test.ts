// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parse } from "yaml";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";
import { plantEventPayload } from "@/test/helpers/github-event";
import { atRepositoryRoot } from "@/test/helpers/repository-root";

type DependabotUpdate = {
  "package-ecosystem"?: string;
  directories?: string[];
  "target-branch"?: string;
  schedule?: { interval?: string };
  groups?: Record<string, { patterns?: string[] }>;
  "commit-message"?: {
    prefix?: string;
    "prefix-development"?: string;
    include?: string;
  };
};

type DependabotConfig = {
  version?: unknown;
  updates?: DependabotUpdate[];
};

const readDependabotConfig = (): DependabotConfig =>
  parse(readFileSync(atRepositoryRoot(".github/dependabot.yml"), "utf8"));

test("opens one weekly pull request into development grouping every npm dependency of the root and of scripts/ci/claude-code", () => {
  const config = readDependabotConfig();

  expect(config.version).toBe(2);
  expect(config.updates).toHaveLength(1);
  const [update] = config.updates ?? [];
  expect(update["package-ecosystem"]).toBe("npm");
  expect(update.directories).toEqual(["/", "/scripts/ci/claude-code"]);
  expect(update["target-branch"]).toBe("development");
  expect(update.schedule?.interval).toBe("weekly");
  expect(
    Object.values(update.groups ?? {}).map((group) => group.patterns),
  ).toEqual([["*"]]);
  expect(
    config.updates?.map((entry) => entry["package-ecosystem"]),
  ).not.toContain("github-actions");
});

test("titles the grouped pull request with the build(deps) prefix, a title the pr-title gate passes", async () => {
  const [update] = readDependabotConfig().updates ?? [];
  const commitMessage = update["commit-message"];
  const [groupName] = Object.keys(update.groups ?? {});
  const title = `${commitMessage?.prefix}: bump the ${groupName} group across 2 directories with 3 updates`;

  const { code, lines } = await runGateCli({
    id: "pr-title",
    tree: plantTree({ "README.md": "fixture\n" }),
    env: {
      GITHUB_EVENT_PATH: plantEventPayload({ pull_request: { title } }),
    },
  });

  expect({
    prefix: commitMessage?.prefix,
    include: commitMessage?.include,
    prefixDevelopment:
      commitMessage?.["prefix-development"] ?? commitMessage?.prefix,
    gate: { title, code, lastLine: lines.at(-1) },
  }).toEqual({
    prefix: "build(deps)",
    include: undefined,
    prefixDevelopment: "build(deps)",
    gate: { title, code: 0, lastLine: "PR title gate PASSED" },
  });
}, 60_000);
