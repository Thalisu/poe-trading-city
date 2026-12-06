// @vitest-environment node
import { expect, test } from "vitest";

import {
  listWorkflowFiles,
  readWorkflow,
  type WorkflowJob,
} from "@/test/helpers/workflows";

// GitHub accepts `on:` as a single event name, a list of names or a map keyed by name.
const triggerEvents = (on: unknown): string[] => {
  if (typeof on === "string") return [on];
  if (Array.isArray(on)) return on.map(String);
  if (on && typeof on === "object") return Object.keys(on);
  return [];
};

const checksOutCode = (job: WorkflowJob) =>
  (job.steps ?? []).some((step) => step.uses?.startsWith("actions/checkout@"));

test("a workflow on pull_request_target never checks out or reads the pull request's branch, holds no secret, and grants write only to a job that checks out nothing, since it runs in the base repository for fork pull requests too", () => {
  const targetWorkflows = listWorkflowFiles().filter((fileName) =>
    triggerEvents(readWorkflow(fileName).on).includes("pull_request_target"),
  );

  const exposures = targetWorkflows.map((fileName) => {
    const workflow = readWorkflow(fileName);
    const jobs = Object.entries(workflow.jobs ?? {});
    const text = JSON.stringify(workflow);
    return {
      workflow: fileName,
      checksOutAnotherRef: jobs
        .flatMap(([, job]) => job.steps ?? [])
        .some(
          (step) =>
            step.uses?.startsWith("actions/checkout@") &&
            (step.with?.ref !== undefined ||
              step.with?.repository !== undefined ||
              step.with?.["allow-unsafe-pr-checkout"] !== undefined),
        ),
      readsPullRequestBranch:
        /github\.head_ref|github\.event\.pull_request\.head\.(ref|label|repo)/.test(
          text,
        ),
      usesSecrets: /secrets\./.test(text),
      writesWhileCheckingOutCode: jobs
        .filter(
          ([, job]) =>
            checksOutCode(job) &&
            Object.values(job.permissions ?? {}).includes("write"),
        )
        .map(([id]) => id),
    };
  });

  expect(targetWorkflows).not.toHaveLength(0);
  expect(exposures).toEqual(
    targetWorkflows.map((workflow) => ({
      workflow,
      checksOutAnotherRef: false,
      readsPullRequestBranch: false,
      usesSecrets: false,
      writesWhileCheckingOutCode: [],
    })),
  );
});
