// @vitest-environment node
import { expect, test } from "vitest";

import { startFakeGitHub } from "@/test/helpers/fake-github";
import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

const coverageMetric = (total: number, covered: number) => ({
  total,
  covered,
  skipped: 0,
  pct: Math.round((covered / total) * 10_000) / 100,
});

const coverageSummary = () => {
  const entry = {
    lines: coverageMetric(200, 180),
    statements: coverageMetric(220, 190),
    functions: coverageMetric(40, 34),
    branches: coverageMetric(60, 45),
  };
  return `${JSON.stringify({ total: entry, "/fixture/lib/math.ts": entry }, null, 2)}\n`;
};

test(
  "passes with no floor to ratchet against while development has no green push run",
  async () => {
    const github = await startFakeGitHub({
      repository: "acme/trading-city",
      workflowFile: "ci.yml",
      routes: {
        "GET /repos/acme/trading-city/actions/workflows/ci.yml/runs": {
          json: { total_count: 0, workflow_runs: [] },
        },
      },
    });
    const tree = plantTree({ "coverage/coverage-summary.json": coverageSummary() });

    const { code, lines } = await runGateCli({ id: "coverage", tree, env: github.env });

    expect({ code, lastTwoLines: lines.slice(-2) }).toEqual({
      code: 0,
      lastTwoLines: ["no green run on the base branch to ratchet against", "Coverage gate PASSED"],
    });
  },
  60_000,
);
