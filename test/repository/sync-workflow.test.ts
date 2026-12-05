// @vitest-environment node
import { expect, test } from "vitest";

import { readWorkflow } from "@/test/helpers/workflows";

test("runs every 30 minutes and on demand, on the production branch's code, with the write role's URL from SYNC_DATABASE_URL", () => {
  const workflow = readWorkflow("sync.yml");
  const steps = workflow.jobs?.sync?.steps ?? [];
  const checkout = steps.find((step) =>
    step.uses?.startsWith("actions/checkout@"),
  );
  const syncStep = steps.find((step) => /\bpnpm sync\b/.test(step.run ?? ""));

  expect({
    crons: workflow.on?.schedule?.map((entry) => entry.cron),
    runsOnDemand: workflow.on ? "workflow_dispatch" in workflow.on : false,
    checkedOutRef: checkout?.with?.ref,
    syncDatabaseUrl: syncStep?.env?.DATABASE_URL,
  }).toEqual({
    crons: ["7,37 * * * *"],
    runsOnDemand: true,
    checkedOutRef: "production",
    syncDatabaseUrl: "${{ secrets.SYNC_DATABASE_URL }}",
  });
});

test("never overlaps two sync runs nor cancels one in progress, on any ref", () => {
  const workflow = readWorkflow("sync.yml");

  expect(workflow.concurrency).toEqual({
    group: "sync",
    "cancel-in-progress": false,
  });
});
