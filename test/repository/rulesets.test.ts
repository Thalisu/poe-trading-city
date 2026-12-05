// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

import { parseVersionedRuleset } from "@/scripts/ci/rules/model";
import { atRepositoryRoot } from "@/test/helpers/repository-root";

const readRuleset = (fileName: string) => {
  const path = atRepositoryRoot(`.github/rulesets/${fileName}`);
  const json: unknown = existsSync(path)
    ? JSON.parse(readFileSync(path, "utf8"))
    : null;
  return parseVersionedRuleset({ json });
};

test("the development ruleset blocks deletion and force pushes, requires a squash-only pull request and every gate, and lets the owner bypass always", () => {
  const parsed = readRuleset("development.json");

  expect(parsed.kind).toBe("parsed");
  if (parsed.kind !== "parsed") return;
  const ruleset = parsed.value;
  const rule = (kind: string) => ruleset.rules.find((r) => r.kind === kind);

  expect(ruleset.target).toBe("branch");
  expect(ruleset.enforcement).toBe("active");
  expect(ruleset.conditions.refName.include).toEqual([
    "refs/heads/development",
  ]);
  expect(rule("deletion")).toEqual({ kind: "deletion" });
  expect(rule("non_fast_forward")).toEqual({ kind: "non_fast_forward" });
  expect(rule("pull_request")).toMatchObject({
    kind: "pull_request",
    requiredApprovingReviewCount: 0,
    allowedMergeMethods: ["squash"],
  });
  const statusChecks = rule("required_status_checks");
  expect(statusChecks).toMatchObject({
    kind: "required_status_checks",
    strict: false,
  });
  expect(
    statusChecks?.kind === "required_status_checks"
      ? [...statusChecks.contexts].sort()
      : null,
  ).toEqual(
    [
      "static-gates",
      "unit-tests",
      "coverage",
      "e2e",
      "ai-review",
      "pr-title",
    ].sort(),
  );
  expect(ruleset.bypassActors).toEqual([
    { actorId: 5, actorType: "RepositoryRole", bypassMode: "always" },
  ]);
});

test("the production ruleset blocks deletion and force pushes, requires a merge-commit-only pull request and every release gate, and lets the owner bypass always", () => {
  const parsed = readRuleset("production.json");

  expect(parsed.kind).toBe("parsed");
  if (parsed.kind !== "parsed") return;
  const ruleset = parsed.value;
  const rule = (kind: string) => ruleset.rules.find((r) => r.kind === kind);

  expect(ruleset.target).toBe("branch");
  expect(ruleset.enforcement).toBe("active");
  expect(ruleset.conditions.refName.include).toEqual(["refs/heads/production"]);
  expect(rule("deletion")).toEqual({ kind: "deletion" });
  expect(rule("non_fast_forward")).toEqual({ kind: "non_fast_forward" });
  expect(rule("pull_request")).toMatchObject({
    kind: "pull_request",
    requiredApprovingReviewCount: 0,
    allowedMergeMethods: ["merge"],
  });
  const statusChecks = rule("required_status_checks");
  expect(statusChecks).toMatchObject({
    kind: "required_status_checks",
    strict: false,
  });
  expect(
    statusChecks?.kind === "required_status_checks"
      ? [...statusChecks.contexts].sort()
      : null,
  ).toEqual(
    [
      "static-gates",
      "unit-tests",
      "coverage",
      "e2e",
      "mutation-testing",
      "production-source-guard",
    ].sort(),
  );
  expect(ruleset.bypassActors).toEqual([
    { actorId: 5, actorType: "RepositoryRole", bypassMode: "always" },
  ]);
});
