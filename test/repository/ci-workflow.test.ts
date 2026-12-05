// @vitest-environment node
import { expect, test } from "vitest";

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
