// @vitest-environment node
import { expect, test } from "vitest";

import { conditionTerms } from "@/test/helpers/workflow-conditions";
import { listWorkflowFiles, readWorkflow } from "@/test/helpers/workflows";

test("runs mutation-testing only on pull requests into production, as its own job running its gate", () => {
  const job = readWorkflow("ci.yml").jobs?.["mutation-testing"];

  expect({
    exists: job !== undefined,
    condition: conditionTerms(job?.if),
    runsGate: (job?.steps ?? []).some(
      (step) => (step.run ?? "").trim() === "pnpm gate mutation-testing",
    ),
  }).toEqual({
    exists: true,
    condition: [
      "github.base_ref=='production'",
      "github.event_name=='pull_request'",
    ],
    runsGate: true,
  });
});

test("judges the source of every pull request into production on pull_request_target and reports the verdict as the production-source-guard commit status on its head commit, a name no job reports, so a fork's own workflow cannot satisfy that required check", () => {
  const workflowFiles = listWorkflowFiles();
  const workflows = workflowFiles.map((fileName) => readWorkflow(fileName));
  const guardWorkflows = workflows.filter((workflow) =>
    Object.values(workflow.jobs ?? {}).some((job) =>
      (job.steps ?? []).some(
        (step) =>
          (step.run ?? "").trim() === "pnpm gate production-source-guard",
      ),
    ),
  );
  const [guard] = guardWorkflows;
  const jobs = Object.entries(guard?.jobs ?? {});
  const judge = jobs.find(([, job]) =>
    (job.steps ?? []).some(
      (step) => (step.run ?? "").trim() === "pnpm gate production-source-guard",
    ),
  );
  const reporters = jobs.flatMap(([, job]) =>
    (job.steps ?? [])
      .filter((step) =>
        /\bgh api\b[\s\S]*\/statuses\/\$HEAD_SHA\b/.test(step.run ?? ""),
      )
      .map((step) => ({ job, step })),
  );
  const [reporter] = reporters;
  const needs = reporter?.job.needs;

  expect({
    guardWorkflows: guardWorkflows.length,
    trigger: guard?.on?.pull_request_target,
    otherTriggers: Object.keys(guard?.on ?? {}).filter(
      (event) => event !== "pull_request_target",
    ),
    reporters: reporters.length,
    reporterWaitsOnJudge: [needs ?? []].flat().includes(judge?.[0] ?? ""),
    reporterRunsUnlessCancelled: conditionTerms(reporter?.job.if),
    reportedCommit: reporter?.step.env?.HEAD_SHA,
    reportedContext: /\bcontext=production-source-guard\b/.test(
      reporter?.step.run ?? "",
    ),
    reportedState: reporter?.step.env?.VERDICT,
    jobsNamedLikeTheCheck: workflowFiles.flatMap((fileName, index) =>
      Object.entries(workflows[index].jobs ?? {})
        .filter(
          ([id, job]) =>
            id === "production-source-guard" ||
            (job as { name?: string }).name === "production-source-guard",
        )
        .map(([id]) => `${fileName} > ${id}`),
    ),
  }).toEqual({
    guardWorkflows: 1,
    trigger: {
      branches: ["production"],
      types: ["opened", "edited", "synchronize", "reopened"],
    },
    otherTriggers: [],
    reporters: 1,
    reporterWaitsOnJudge: true,
    reporterRunsUnlessCancelled: ["!cancelled()"],
    reportedCommit: "${{ github.event.pull_request.head.sha }}",
    reportedContext: true,
    reportedState: `\${{ needs.${judge?.[0]}.result == 'success' && 'success' || 'failure' }}`,
    jobsNamedLikeTheCheck: [],
  });
});
