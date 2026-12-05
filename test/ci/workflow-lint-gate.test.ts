// @vitest-environment node
import { expect, test } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

const workflowWithTemplateInjection = `name: ci

on:
  pull_request:

permissions: {}

jobs:
  greet:
    name: greet
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2
        with:
          persist-credentials: false
      - name: echo title
        run: echo "\${{ github.event.pull_request.title }}"
`;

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
