// @vitest-environment node
import { expect, test } from "vitest";

import {
  listWorkflowFiles,
  readWorkflow,
  type WorkflowJob,
} from "@/test/helpers/workflows";

test("every workflow step that installs dependencies uses a frozen lockfile", () => {
  const installSteps = listWorkflowFiles().flatMap((fileName) =>
    Object.entries(readWorkflow(fileName).jobs ?? {}).flatMap(
      ([jobName, job]) =>
        (job.steps ?? [])
          .filter((step) => /\bpnpm (install|i)\b/.test(step.run ?? ""))
          .map((step) => ({
            step: `${fileName} > ${jobName} > ${step.run}`,
            frozenLockfile: /--frozen-lockfile\b/.test(step.run ?? ""),
          })),
    ),
  );

  expect(installSteps).not.toHaveLength(0);
  expect(installSteps).toEqual(
    installSteps.map(({ step }) => ({ step, frozenLockfile: true })),
  );
});

test("a job that holds a credential installs without running install scripts", () => {
  const holdsCredential = (job: WorkflowJob) =>
    Object.values(job.permissions ?? {}).includes("write") ||
    (job.steps ?? []).some((step) =>
      Object.values(step.env ?? {}).some((value) =>
        /secrets\.(?!GITHUB_TOKEN\b)/.test(value),
      ),
    );

  const installSteps = listWorkflowFiles().flatMap((fileName) =>
    Object.entries(readWorkflow(fileName).jobs ?? {})
      .filter(([, job]) => holdsCredential(job))
      .flatMap(([jobName, job]) =>
        (job.steps ?? [])
          .filter((step) => /\bpnpm (install|i)\b/.test(step.run ?? ""))
          .map((step) => ({
            step: `${fileName} > ${jobName} > ${step.run}`,
            ignoresScripts: /--ignore-scripts\b/.test(step.run ?? ""),
          })),
      ),
  );

  expect(installSteps).not.toHaveLength(0);
  expect(installSteps).toEqual(
    installSteps.map(({ step }) => ({ step, ignoresScripts: true })),
  );
});
