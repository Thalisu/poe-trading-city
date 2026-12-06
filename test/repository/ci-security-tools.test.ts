// @vitest-environment node
import { expect, test } from "vitest";

import {
  checkoutFetchDepth,
  jobsRunningUnitSuite,
  localActionStep,
  readLocalAction,
  readWorkflow,
  runsUnitSuite,
  stepRun,
} from "@/test/helpers/workflows";

const securityGates = new Set([
  "pnpm gate sast",
  "pnpm gate dependency-audit",
  "pnpm gate secret-scan",
  "pnpm gate workflow-lint",
  "pnpm gate public-env",
]);

const scannerTools = ["semgrep", "zizmor", "gitleaks"];

const describeAction = (name: string | undefined) => {
  const action = name === undefined ? undefined : readLocalAction(name);
  if (action === undefined) return undefined;
  const runLines = (action.runs?.steps ?? []).map(stepRun);
  return {
    using: action.runs?.using,
    installedTools: scannerTools.filter((tool) =>
      runLines.some((line) => new RegExp(`\\b${tool}\\b`).test(line)),
    ),
    addsToGithubPath: runLines.some((line) => line.includes("GITHUB_PATH")),
  };
};

const scannerAction = {
  using: "composite",
  installedTools: scannerTools,
  addsToGithubPath: true,
};

test("checks out the whole history and puts semgrep, zizmor and gitleaks on PATH through a local action before the unit suite in every job that runs it and before the first security gate of static-gates", () => {
  const workflow = readWorkflow("ci.yml");
  const jobs = workflow.jobs ?? {};
  const suiteJobs = jobsRunningUnitSuite(workflow);

  const suiteVerdict = (id: string) => {
    const steps = jobs[id]?.steps ?? [];
    const tools = localActionStep(steps);
    const suiteIndex = steps.findIndex(runsUnitSuite);
    return {
      checkoutFetchDepth: checkoutFetchDepth(steps),
      toolsBeforeSuite: tools !== undefined && tools.index < suiteIndex,
      action: describeAction(tools?.name),
    };
  };

  const staticSteps = jobs["static-gates"]?.steps ?? [];
  const staticTools = localActionStep(staticSteps);
  const installIndex = staticSteps.findIndex(
    (step) => stepRun(step) === "pnpm install --frozen-lockfile",
  );
  const firstSecurityGateIndex = staticSteps.findIndex((step) =>
    securityGates.has(stepRun(step)),
  );

  expect({
    suiteJobs,
    suiteVerdicts: Object.fromEntries(
      suiteJobs.map((id) => [id, suiteVerdict(id)]),
    ),
    staticGates: {
      checkoutFetchDepth: checkoutFetchDepth(staticSteps),
      toolsAfterInstall:
        staticTools !== undefined &&
        installIndex !== -1 &&
        staticTools.index > installIndex,
      toolsBeforeFirstSecurityGate:
        staticTools !== undefined &&
        firstSecurityGateIndex !== -1 &&
        staticTools.index < firstSecurityGateIndex,
      action: describeAction(staticTools?.name),
    },
  }).toEqual({
    suiteJobs: expect.arrayContaining([
      "coverage",
      "mutation-testing",
      "unit-tests",
    ]),
    suiteVerdicts: Object.fromEntries(
      suiteJobs.map((id) => [
        id,
        {
          checkoutFetchDepth: 0,
          toolsBeforeSuite: true,
          action: scannerAction,
        },
      ]),
    ),
    staticGates: {
      checkoutFetchDepth: 0,
      toolsAfterInstall: true,
      toolsBeforeFirstSecurityGate: true,
      action: scannerAction,
    },
  });
});
