// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parse } from "yaml";

import { atRepositoryRoot } from "@/test/helpers/repository-root";

type DependabotUpdate = {
  "package-ecosystem"?: string;
  directories?: string[];
  "target-branch"?: string;
  schedule?: { interval?: string };
  groups?: Record<string, { patterns?: string[] }>;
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
