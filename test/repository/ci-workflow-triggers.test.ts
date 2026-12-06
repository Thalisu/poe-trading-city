// @vitest-environment node
import { expect, test } from "vitest";

import { jobsRunningOnPullRequestInto } from "@/test/helpers/workflow-conditions";
import { readWorkflow } from "@/test/helpers/workflows";

test("runs unit tests on ubuntu-latest with pnpm and the .nvmrc Node for pull requests into development and production and pushes to development", () => {
  const workflow = readWorkflow("ci.yml");
  const job = workflow.jobs?.["unit-tests"];
  const steps = job?.steps ?? [];
  const setupNode = steps.find((step) =>
    step.uses?.startsWith("actions/setup-node@"),
  );

  expect({
    pullRequestBranches: [
      ...(workflow.on?.pull_request?.branches ?? []),
    ].sort(),
    pushBranches: workflow.on?.push?.branches,
    runsOn: job?.["runs-on"],
    nodeVersionFile: setupNode?.with?.["node-version-file"],
    pinsLiteralNodeVersion: setupNode?.with
      ? "node-version" in setupNode.with
      : null,
    setsUpPnpm: steps.some((step) =>
      step.uses?.startsWith("pnpm/action-setup@"),
    ),
    installsWithPnpm: steps.some((step) =>
      /\bpnpm install\b/.test(step.run ?? ""),
    ),
    runsPnpmTest: steps.some((step) => /\bpnpm test\b/.test(step.run ?? "")),
  }).toEqual({
    pullRequestBranches: ["development", "production"],
    pushBranches: ["development"],
    runsOn: "ubuntu-latest",
    nodeVersionFile: ".nvmrc",
    pinsLiteralNodeVersion: false,
    setsUpPnpm: true,
    installsWithPnpm: true,
    runsPnpmTest: true,
  });
});

test("cancels the run still going on the old head when a new push lands on the same pull request or branch", () => {
  const { concurrency } = readWorkflow("ci.yml");
  const group =
    typeof concurrency === "string" ? concurrency : (concurrency?.group ?? "");

  expect({
    cancelsInProgress:
      typeof concurrency === "object" && concurrency["cancel-in-progress"],
    keyedOnWorkflow: /\bgithub\.workflow\b/.test(group),
    keyedOnPullRequestOrRef:
      /\bgithub\.(ref|head_ref|event\.pull_request\.number)\b/.test(group),
  }).toEqual({
    cancelsInProgress: true,
    keyedOnWorkflow: true,
    keyedOnPullRequestOrRef: true,
  });
});

test("runs every job of a pull request into development on a pull request into production too, other than ai-review and pr-title", () => {
  const workflow = readWorkflow("ci.yml");
  const scopedToDevelopment = ["ai-review", "pr-title"];
  const developmentJobs = jobsRunningOnPullRequestInto(
    workflow,
    "development",
  ).filter((id) => !scopedToDevelopment.includes(id));
  const productionJobs = jobsRunningOnPullRequestInto(workflow, "production");

  expect({
    developmentRunsJobs: developmentJobs.length > 0,
    missingOnProduction: developmentJobs.filter(
      (id) => !productionJobs.includes(id),
    ),
  }).toEqual({
    developmentRunsJobs: true,
    missingOnProduction: [],
  });
});
