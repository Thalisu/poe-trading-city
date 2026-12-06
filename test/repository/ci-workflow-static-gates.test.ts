// @vitest-environment node
import { expect, test } from "vitest";

import { readWorkflow, type WorkflowStep } from "@/test/helpers/workflows";

test("gives every pull request a Node version verdict from its own static-gates step, run as pnpm gate node-version after a frozen-lockfile install on the .nvmrc Node", () => {
  const job = readWorkflow("ci.yml").jobs?.["static-gates"];
  const steps = job?.steps ?? [];
  const run = (index: number) => (steps[index]?.run ?? "").trim();
  const setupNode = steps.find((step) =>
    step.uses?.startsWith("actions/setup-node@"),
  );
  const installIndex = steps.findIndex(
    (_, index) => run(index) === "pnpm install --frozen-lockfile",
  );
  const gateIndexes = steps.flatMap((_, index) =>
    /\bpnpm gate\b/.test(run(index)) ? [index] : [],
  );

  expect({
    exists: job !== undefined,
    runsOn: job?.["runs-on"],
    checksOut: steps.some((step) => step.uses?.startsWith("actions/checkout@")),
    setsUpPnpm: steps.some((step) =>
      step.uses?.startsWith("pnpm/action-setup@"),
    ),
    nodeVersionFile: setupNode?.with?.["node-version-file"],
    pinsLiteralNodeVersion: setupNode?.with
      ? "node-version" in setupNode.with
      : null,
    installsWithFrozenLockfile: installIndex !== -1,
    gateStepsRunOneGateEach: gateIndexes.every((index) =>
      /^pnpm gate [\w-]+$/.test(run(index)),
    ),
    gateStepsFollowInstall:
      installIndex !== -1 && gateIndexes.every((index) => index > installIndex),
    firstGate: gateIndexes.length > 0 ? run(gateIndexes[0]) : null,
  }).toEqual({
    exists: true,
    runsOn: "ubuntu-latest",
    checksOut: true,
    setsUpPnpm: true,
    nodeVersionFile: ".nvmrc",
    pinsLiteralNodeVersion: false,
    installsWithFrozenLockfile: true,
    gateStepsRunOneGateEach: true,
    gateStepsFollowInstall: true,
    firstGate: "pnpm gate node-version",
  });
});

test("gives every pull request a verdict per static gate from its own static-gates step, running format, lint, typecheck, dead-code, duplication, sast, dependency-audit, secret-scan, workflow-lint, public-env and ruleset-drift after node-version", () => {
  const steps = readWorkflow("ci.yml").jobs?.["static-gates"]?.steps ?? [];
  const gateRuns = steps
    .map((step) => (step.run ?? "").trim())
    .filter((run) => /\bpnpm gate\b/.test(run));

  expect(gateRuns).toEqual([
    "pnpm gate node-version",
    "pnpm gate format",
    "pnpm gate lint",
    "pnpm gate typecheck",
    "pnpm gate dead-code",
    "pnpm gate duplication",
    "pnpm gate sast",
    "pnpm gate dependency-audit",
    "pnpm gate secret-scan",
    "pnpm gate workflow-lint",
    "pnpm gate public-env",
    "pnpm gate ruleset-drift",
  ]);
});

test("runs every static gate even after an earlier gate went red, skipping the gates only when the run was cancelled or the install failed", () => {
  const steps = readWorkflow("ci.yml").jobs?.["static-gates"]?.steps ?? [];
  const installId = steps.find(
    (step) => (step.run ?? "").trim() === "pnpm install --frozen-lockfile",
  )?.id;
  const runsAfterRedGate = `\${{ !cancelled() && steps.${installId}.outcome == 'success' }}`;
  const gates = steps.filter((step) => /\bpnpm gate\b/.test(step.run ?? ""));

  expect({
    installHasId: typeof installId === "string" && installId.length > 0,
    gateConditions: gates.map((step) => ({
      gate: (step.run ?? "").trim(),
      if: step.if?.trim(),
    })),
  }).toEqual({
    installHasId: true,
    gateConditions: [
      "node-version",
      "format",
      "lint",
      "typecheck",
      "dead-code",
      "duplication",
      "sast",
      "dependency-audit",
      "secret-scan",
      "workflow-lint",
      "public-env",
      "ruleset-drift",
    ].map((id) => ({ gate: `pnpm gate ${id}`, if: runsAfterRedGate })),
  });
});

test("hands the CI token, with read access to contents, only to the ruleset-drift step of static-gates", () => {
  const job = readWorkflow("ci.yml").jobs?.["static-gates"];
  const steps = job?.steps ?? [];
  const isRulesetDrift = (step: WorkflowStep) =>
    (step.run ?? "").trim() === "pnpm gate ruleset-drift";

  expect({
    rulesetDriftEnv: steps.find(isRulesetDrift)?.env,
    contentsPermission:
      typeof job?.permissions === "object"
        ? job.permissions.contents
        : job?.permissions,
    otherStepsWithToken: steps
      .filter((step) => !isRulesetDrift(step))
      .filter((step) =>
        /\bgithub\.token\b|\bsecrets\.GITHUB_TOKEN\b/.test(
          JSON.stringify({ env: step.env, with: step.with, run: step.run }),
        ),
      )
      .map((step) => step.name ?? step.uses ?? (step.run ?? "").trim()),
  }).toEqual({
    rulesetDriftEnv: { GITHUB_TOKEN: "${{ github.token }}" },
    contentsPermission: "read",
    otherStepsWithToken: [],
  });
});
