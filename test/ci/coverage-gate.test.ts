// @vitest-environment node
import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";

import { startFakeGitHub } from "@/test/helpers/fake-github";
import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

const coverageMetric = (total: number, covered: number) => ({
  total,
  covered,
  skipped: 0,
  pct: Math.round((covered / total) * 10_000) / 100,
});

type CoverageMetricName = "lines" | "statements" | "functions" | "branches";

const coverageSummary = (
  covered: Partial<Record<CoverageMetricName, number>> = {},
) => {
  const entry = {
    lines: coverageMetric(200, covered.lines ?? 180),
    statements: coverageMetric(220, covered.statements ?? 190),
    functions: coverageMetric(40, covered.functions ?? 34),
    branches: coverageMetric(60, covered.branches ?? 45),
  };
  return `${JSON.stringify({ total: entry, "/fixture/lib/math.ts": entry }, null, 2)}\n`;
};

const coverageMetricNames: readonly CoverageMetricName[] = [
  "lines",
  "statements",
  "functions",
  "branches",
];

const startFakeGitHubWithGreenFloor = (floorSummary: string) => {
  const floorArchive = zipSync({ "coverage-summary.json": strToU8(floorSummary) });
  return startFakeGitHub({
    repository: "acme/trading-city",
    workflowFile: "ci.yml",
    routes: (url) => ({
      "GET /repos/acme/trading-city/actions/workflows/ci.yml/runs": {
        json: {
          total_count: 1,
          workflow_runs: [
            {
              id: 4242,
              event: "push",
              head_branch: "development",
              status: "completed",
              conclusion: "success",
              html_url: "https://github.com/acme/trading-city/actions/runs/4242",
            },
          ],
        },
      },
      "GET /repos/acme/trading-city/actions/runs/4242/artifacts": {
        json: {
          total_count: 1,
          artifacts: [
            {
              id: 9001,
              name: "coverage-summary",
              expired: false,
              archive_download_url: `${url}/repos/acme/trading-city/actions/artifacts/9001/zip`,
            },
          ],
        },
      },
      "GET /repos/acme/trading-city/actions/artifacts/9001/zip": { bytes: floorArchive },
    }),
  });
};

const mentionsPercentage = (line: string, pct: string) =>
  new RegExp(
    `(?<![\\d.])${pct.replace(".", "\\.")}${pct.includes(".") ? "0*" : "(?:\\.0+)?"}(?![\\d])`,
  ).test(line);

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

test(
  "fails naming the floor and the value of each metric that dropped below the last green development run, and only those",
  async () => {
    const github = await startFakeGitHubWithGreenFloor(
      coverageSummary({ lines: 185, branches: 48, functions: 32 }),
    );
    const tree = plantTree({ "coverage/coverage-summary.json": coverageSummary() });

    const { code, lines } = await runGateCli({ id: "coverage", tree, env: github.env });

    const report = lines.slice(0, -1);
    const linesNaming = (metric: CoverageMetricName) =>
      report.filter((line) => new RegExp(`\\b${metric}\\b`, "i").test(line));
    const namedMetrics = coverageMetricNames.filter((metric) => linesNaming(metric).length > 0);
    const dropsReadable = {
      lines: linesNaming("lines").every(
        (line) => mentionsPercentage(line, "92.5") && mentionsPercentage(line, "90"),
      ),
      branches: linesNaming("branches").every(
        (line) => mentionsPercentage(line, "80") && mentionsPercentage(line, "75"),
      ),
    };

    expect({
      failed: code !== 0,
      verdict: lines.at(-1),
      namedMetrics,
      dropsReadable,
    }).toEqual({
      failed: true,
      verdict: expect.stringMatching(/^Coverage gate FAILED/),
      namedMetrics: ["lines", "branches"],
      dropsReadable: { lines: true, branches: true },
    });
  },
  60_000,
);

test(
  "passes against the last green development run when every metric holds at or above its floor, an equal metric included",
  async () => {
    const github = await startFakeGitHubWithGreenFloor(
      coverageSummary({ lines: 180, statements: 185, functions: 30, branches: 40 }),
    );
    const tree = plantTree({ "coverage/coverage-summary.json": coverageSummary() });

    const { code, lines } = await runGateCli({ id: "coverage", tree, env: github.env });

    expect({
      code,
      verdict: lines.at(-1),
      noFloorLines: lines.filter((line) =>
        line.includes("no green run on the base branch to ratchet against"),
      ),
      errorLines: lines.filter((line) => line.startsWith("::error")),
    }).toEqual({
      code: 0,
      verdict: "Coverage gate PASSED",
      noFloorLines: [],
      errorLines: [],
    });
  },
  60_000,
);
