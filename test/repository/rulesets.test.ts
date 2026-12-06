// @vitest-environment node
import { readdirSync } from "node:fs";
import { expect, test } from "vitest";

import { parseVersionedRuleset } from "@/scripts/ci/rules/model";
import { parseRepositorySettings } from "@/scripts/ci/rules/settings";
import {
  atRepositoryRoot,
  readJsonAtRoot,
} from "@/test/helpers/repository-root";
import { listWorkflowFiles, readWorkflow } from "@/test/helpers/workflows";

const readRuleset = (fileName: string) =>
  parseVersionedRuleset({
    json: readJsonAtRoot(`.github/rulesets/${fileName}`),
  });

const listRulesetFiles = (): string[] =>
  readdirSync(atRepositoryRoot(".github/rulesets"))
    .filter((name) => name.endsWith(".json"))
    .sort();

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

test("every required status check of every versioned ruleset is reported by a job of the CI workflow or by a commit status a workflow posts", () => {
  const statusContexts = listWorkflowFiles().flatMap((fileName) =>
    Object.values(readWorkflow(fileName).jobs ?? {}).flatMap((job) =>
      (job.steps ?? []).flatMap((step) => {
        const run = step.run ?? "";
        const context = /\/statuses\/[\s\S]*\bcontext=([\w-]+)/.exec(run);
        return context ? [context[1]] : [];
      }),
    ),
  );
  const jobs = [
    ...Object.keys(readWorkflow("ci.yml").jobs ?? {}),
    ...statusContexts,
  ];
  const files = listRulesetFiles();
  expect(files.length).toBeGreaterThan(0);

  const checksWithNoJob = Object.fromEntries(
    files.map((fileName) => {
      const parsed = readRuleset(fileName);
      if (parsed.kind !== "parsed") return [fileName, parsed];
      const contexts = parsed.value.rules.flatMap((rule) =>
        rule.kind === "required_status_checks" ? rule.contexts : [],
      );
      return [fileName, contexts.filter((context) => !jobs.includes(context))];
    }),
  );

  expect(checksWithNoJob).toEqual(
    Object.fromEntries(files.map((fileName) => [fileName, []])),
  );
});

test("the versioned repository settings make squash commits take the pull request title and body, and delete head branches after merge", () => {
  const parsed = parseRepositorySettings({
    json: readJsonAtRoot(".github/repository-settings.json"),
  });

  expect(parsed).toEqual({
    kind: "parsed",
    value: {
      squashMergeCommitTitle: "PR_TITLE",
      squashMergeCommitMessage: "PR_BODY",
      deleteBranchOnMerge: true,
    },
  });
});
