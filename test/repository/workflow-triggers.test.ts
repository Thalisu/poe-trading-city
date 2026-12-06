// @vitest-environment node
import { expect, test } from "vitest";

import { listWorkflowFiles, readWorkflow } from "@/test/helpers/workflows";

// GitHub accepts `on:` as a single event name, a list of names or a map keyed by name.
const triggerEvents = (on: unknown): string[] => {
  if (typeof on === "string") return [on];
  if (Array.isArray(on)) return on.map(String);
  if (on && typeof on === "object") return Object.keys(on);
  return [];
};

test("no workflow runs on pull_request_target, which hands the repository's secrets to fork code", () => {
  const workflowFiles = listWorkflowFiles();
  const triggersByWorkflow = workflowFiles.map((fileName) => ({
    workflow: fileName,
    runsOnPullRequestTarget: triggerEvents(readWorkflow(fileName).on).includes(
      "pull_request_target",
    ),
  }));

  expect(workflowFiles).not.toHaveLength(0);
  expect(triggersByWorkflow).toEqual(
    workflowFiles.map((workflow) => ({
      workflow,
      runsOnPullRequestTarget: false,
    })),
  );
});
