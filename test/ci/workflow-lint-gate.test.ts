// @vitest-environment node
import { expect, test } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

const pinnedCheckout = "11bd71901bbe5b1630ceea73d27597364c9af683";

const plantedWorkflow = ({
  checkout,
  run,
}: {
  checkout: string;
  run: string;
}) => `name: ci

on:
  pull_request:

permissions: {}

jobs:
  greet:
    name: greet
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@${checkout}
        with:
          persist-credentials: false
      - name: echo title
        run: ${run}
`;

const workflowWithTemplateInjection = plantedWorkflow({
  checkout: `${pinnedCheckout} # v4.2.2`,
  run: 'echo "\${{ github.event.pull_request.title }}"',
});

test("fails with one annotation at the zizmor finding's file and line", async () => {
  const tree = plantTree({
    ".github/workflows/ci.yml": workflowWithTemplateInjection,
  });

  const { lines } = await runGateCli({ id: "workflow-lint", tree });
  const annotations = lines.filter((line) => line.startsWith("::error"));

  expect({
    lastLineFailed:
      lines.at(-1)?.startsWith("Workflow lint gate FAILED") ?? false,
    annotations: annotations.length,
    atFinding: annotations.filter((annotation) =>
      annotation.startsWith("::error file=.github/workflows/ci.yml,line=17,"),
    ).length,
  }).toEqual({
    lastLineFailed: true,
    annotations: 1,
    atFinding: 1,
  });
}, 60_000);

const treeConfigRelaxingActionsPins = `rules:
  unpinned-uses:
    config:
      policies:
        "actions/*": ref-pin
`;

test("fails on an action pinned by tag and passes on the same action pinned by commit SHA, whatever zizmor config the tree carries", async () => {
  const runOn = (checkout: string) =>
    runGateCli({
      id: "workflow-lint",
      tree: plantTree({
        ".github/zizmor.yml": treeConfigRelaxingActionsPins,
        ".github/workflows/ci.yml": plantedWorkflow({
          checkout,
          run: "echo hello",
        }),
      }),
    });
  const verdict = ({ lines }: { lines: readonly string[] }) => ({
    failed: lines.at(-1)?.startsWith("Workflow lint gate FAILED") ?? false,
    passed: lines.at(-1)?.startsWith("Workflow lint gate PASSED") ?? false,
    annotations: lines.filter((line) => line.startsWith("::error")),
  });

  const tagPinned = verdict(await runOn("v5"));
  const shaPinned = verdict(await runOn(pinnedCheckout));

  expect({
    tagPinned: {
      failed: tagPinned.failed,
      annotations: tagPinned.annotations.length,
      atUsesLine: tagPinned.annotations.filter(
        (annotation) =>
          annotation.startsWith(
            "::error file=.github/workflows/ci.yml,line=13,",
          ) && annotation.includes("unpinned-uses"),
      ).length,
    },
    shaPinned: {
      passed: shaPinned.passed,
      annotations: shaPinned.annotations.length,
    },
  }).toEqual({
    tagPinned: {
      failed: true,
      annotations: 1,
      atUsesLine: 1,
    },
    shaPinned: {
      passed: true,
      annotations: 0,
    },
  });
}, 120_000);
