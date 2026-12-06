// @vitest-environment node
import { expect, test } from "vitest";

import { readWorkflow } from "@/test/helpers/workflows";

test("runs its single job on the production branch's code", () => {
  const jobs = Object.values(readWorkflow("sync.yml").jobs ?? {});
  const checkout = jobs[0]?.steps?.find((step) =>
    step.uses?.startsWith("actions/checkout@"),
  );

  expect({
    jobCount: jobs.length,
    checkedOutRef: checkout?.with?.ref,
  }).toEqual({
    jobCount: 1,
    checkedOutRef: "production",
  });
});
