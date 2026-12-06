// @vitest-environment node
import { expect, test } from "vitest";

import { readWorkflow } from "@/test/helpers/workflows";

test("re-runs the pr-title gate when a pull request is opened, edited, pushed to or reopened, on the .nvmrc Node, with no title expression in any run line", () => {
  const workflow = readWorkflow("ci.yml");
  const pullRequest = workflow.on?.pull_request;
  const job = workflow.jobs?.["pr-title"];
  const steps = job?.steps ?? [];
  const setupNode = steps.find((step) =>
    step.uses?.startsWith("actions/setup-node@"),
  );
  const runLines = Object.values(workflow.jobs ?? {}).flatMap((anyJob) =>
    (anyJob.steps ?? []).flatMap((step) =>
      step.run === undefined ? [] : [step.run],
    ),
  );

  expect({
    activityTypes: [...(pullRequest?.types ?? [])].sort(),
    pullRequestBranches: [...(pullRequest?.branches ?? [])].sort(),
    exists: job !== undefined,
    runsOn: job?.["runs-on"],
    nodeVersionFile: setupNode?.with?.["node-version-file"],
    pinsLiteralNodeVersion: setupNode?.with
      ? "node-version" in setupNode.with
      : null,
    installsWithFrozenLockfile: steps.some(
      (step) => step.run?.trim() === "pnpm install --frozen-lockfile",
    ),
    runsPrTitleGate: steps.some(
      (step) => step.run?.trim() === "pnpm gate pr-title",
    ),
    runLinesWithExpressions: runLines.filter((line) => line.includes("${{")),
  }).toEqual({
    activityTypes: ["edited", "opened", "reopened", "synchronize"],
    pullRequestBranches: ["development", "production"],
    exists: true,
    runsOn: "ubuntu-latest",
    nodeVersionFile: ".nvmrc",
    pinsLiteralNodeVersion: false,
    installsWithFrozenLockfile: true,
    runsPrTitleGate: true,
    runLinesWithExpressions: [],
  });
});

test("runs the pr-title gate only on pull requests into development, so a Release pull request into production and a push to development are not judged by their title", () => {
  const job = readWorkflow("ci.yml").jobs?.["pr-title"];

  expect(job?.if).toBe(
    "github.event_name == 'pull_request' && github.base_ref == 'development'",
  );
});

test("never skips a job on a title edit, so a newer run cancelling the old one cannot show a red required check as skipped", () => {
  const jobs = readWorkflow("ci.yml").jobs ?? {};
  const readsActivityType = (condition: string) =>
    /\bgithub\.event\.action\b|\bedited\b/.test(condition);

  expect(
    Object.entries(jobs).flatMap(([id, job]) =>
      job.if !== undefined && readsActivityType(job.if) ? [id] : [],
    ),
  ).toEqual([]);
});
