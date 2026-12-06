// @vitest-environment node
import { expect, test } from "vitest";

import {
  jobsRunningUnitSuite,
  readWorkflow,
  runsUnitSuite,
  stepRun,
  type WorkflowStep,
} from "@/test/helpers/workflows";

test("runs coverage and e2e as checks of their own, keyed coverage and e2e, through pnpm gate on every pull request into development and production, with coverage not waiting on unit-tests", () => {
  const workflow = readWorkflow("ci.yml");
  const describeGateJob = (key: string) => {
    const job = workflow.jobs?.[key];
    return {
      exists: job !== undefined,
      runsGate: (job?.steps ?? []).some(
        (step) => (step.run ?? "").trim() === `pnpm gate ${key}`,
      ),
      restrictedByIf: job !== undefined && "if" in job,
    };
  };
  const coverageNeeds = workflow.jobs?.coverage?.needs ?? [];

  expect({
    pullRequestBranches: [
      ...(workflow.on?.pull_request?.branches ?? []),
    ].sort(),
    coverage: {
      ...describeGateJob("coverage"),
      waitsOnUnitTests: [coverageNeeds].flat().includes("unit-tests"),
    },
    e2e: describeGateJob("e2e"),
  }).toEqual({
    pullRequestBranches: ["development", "production"],
    coverage: {
      exists: true,
      runsGate: true,
      restrictedByIf: false,
      waitsOnUnitTests: false,
    },
    e2e: {
      exists: true,
      runsGate: true,
      restrictedByIf: false,
    },
  });
});

test("starts the local database in every job that runs the unit suite and in e2e, after the frozen-lockfile install that brings the Supabase CLI and before the step that runs their tests, so database-backed tests and flows reach Postgres on CI", () => {
  const workflow = readWorkflow("ci.yml");
  const suiteJobs = jobsRunningUnitSuite(workflow);
  const describeDatabaseStart = (
    key: string,
    runsTests: (step: WorkflowStep) => boolean,
  ) => {
    const steps = workflow.jobs?.[key]?.steps ?? [];
    const runs = steps.map(stepRun);
    const installIndex = runs.indexOf("pnpm install --frozen-lockfile");
    const databaseIndex = runs.indexOf("pnpm db:start");
    const testIndex = steps.findIndex(runsTests);
    return {
      startsDatabase: databaseIndex !== -1,
      afterInstall: installIndex !== -1 && databaseIndex > installIndex,
      beforeTests: databaseIndex !== -1 && databaseIndex < testIndex,
    };
  };
  const startedInTime = {
    startsDatabase: true,
    afterInstall: true,
    beforeTests: true,
  };

  expect({
    suiteJobs,
    suiteVerdicts: Object.fromEntries(
      suiteJobs.map((id) => [id, describeDatabaseStart(id, runsUnitSuite)]),
    ),
    e2e: describeDatabaseStart(
      "e2e",
      (step) => stepRun(step) === "pnpm gate e2e",
    ),
  }).toEqual({
    suiteJobs: expect.arrayContaining([
      "coverage",
      "mutation-testing",
      "unit-tests",
    ]),
    suiteVerdicts: Object.fromEntries(
      suiteJobs.map((id) => [id, startedInTime]),
    ),
    e2e: startedInTime,
  });
});

test("keeps the coverage summary of a push run as the coverage-summary artifact the next pull request reads its floor from, and keeps none from a pull request run", () => {
  const steps = readWorkflow("ci.yml").jobs?.coverage?.steps ?? [];
  const coverageRunIndex = steps.findIndex(
    (step) => (step.run ?? "").trim() === "pnpm test:coverage",
  );
  const uploadIndex = steps.findIndex(
    (step) =>
      step.uses?.startsWith("actions/upload-artifact@") &&
      step.with?.name === "coverage-summary",
  );
  const upload = steps[uploadIndex];

  expect({
    uploadsCoverageSummary: uploadIndex !== -1,
    path: upload?.with?.path,
    onlyOnPush: /\bgithub\.event_name\s*==\s*'push'/.test(upload?.if ?? ""),
    afterCoverageRun: coverageRunIndex !== -1 && uploadIndex > coverageRunIndex,
  }).toEqual({
    uploadsCoverageSummary: true,
    path: "coverage/coverage-summary.json",
    onlyOnPush: true,
    afterCoverageRun: true,
  });
});
