// @vitest-environment node
import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";

import {
  type FakeGitHubResponse,
  startFakeGitHub,
} from "@/test/helpers/fake-github";
import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

const coverageMetric = (total: number, covered: number) => ({
  total,
  covered,
  skipped: 0,
  pct: total === 0 ? 100 : Math.round((covered / total) * 10_000) / 100,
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

const coverageSummaryMeasuringNoLine = () =>
  `${JSON.stringify(
    {
      total: {
        lines: coverageMetric(0, 0),
        statements: coverageMetric(0, 0),
        functions: coverageMetric(0, 0),
        branches: coverageMetric(0, 0),
      },
    },
    null,
    2,
  )}\n`;

const coverageMetricNames: readonly CoverageMetricName[] = [
  "lines",
  "statements",
  "functions",
  "branches",
];

type WorkflowRunFixture = {
  id: number;
  event: "push" | "pull_request";
  headBranch: string;
  conclusion: "success" | "failure" | "cancelled";
  createdAt?: string;
  artifact?: { summary: string; expired?: boolean };
};

const startFakeGitHubWithRuns = (
  runs: readonly WorkflowRunFixture[],
  {
    answers = {},
    ...options
  }: { branch?: string; answers?: Record<string, FakeGitHubResponse> } = {},
) =>
  startFakeGitHub({
    repository: "acme/trading-exile",
    workflowFile: "ci.yml",
    ...options,
    routes: (url) => {
      const routes: Parameters<typeof startFakeGitHub>[0]["routes"] = {
        "GET /repos/acme/trading-exile/actions/workflows/ci.yml/runs": {
          json: {
            total_count: runs.length,
            workflow_runs: runs.map((run) => ({
              id: run.id,
              event: run.event,
              head_branch: run.headBranch,
              status: "completed",
              conclusion: run.conclusion,
              html_url: `https://github.com/acme/trading-exile/actions/runs/${run.id}`,
              ...(run.createdAt === undefined
                ? {}
                : { created_at: run.createdAt }),
            })),
          },
        },
      };
      for (const run of runs) {
        if (run.artifact === undefined) continue;
        const artifactId = run.id + 100_000;
        routes[
          `GET /repos/acme/trading-exile/actions/runs/${run.id}/artifacts`
        ] = {
          json: {
            total_count: 1,
            artifacts: [
              {
                id: artifactId,
                name: "coverage-summary",
                expired: run.artifact.expired ?? false,
                archive_download_url: `${url}/repos/acme/trading-exile/actions/artifacts/${artifactId}/zip`,
              },
            ],
          },
        };
        routes[
          `GET /repos/acme/trading-exile/actions/artifacts/${artifactId}/zip`
        ] = {
          bytes: zipSync({
            "coverage-summary.json": strToU8(run.artifact.summary),
          }),
        };
      }
      return { ...routes, ...answers };
    },
  });

const startFakeGitHubWithGreenFloor = (floorSummary: string) =>
  startFakeGitHubWithRuns([
    {
      id: 4242,
      event: "push",
      headBranch: "development",
      conclusion: "success",
      artifact: { summary: floorSummary },
    },
  ]);

const mentionsPercentage = (line: string, pct: string) =>
  new RegExp(
    `(?<![\\d.])${pct.replace(".", "\\.")}${pct.includes(".") ? "0*" : "(?:\\.0+)?"}(?![\\d])`,
  ).test(line);

test("passes with no floor to ratchet against while development has no green push run", async () => {
  const github = await startFakeGitHub({
    repository: "acme/trading-exile",
    workflowFile: "ci.yml",
    routes: {
      "GET /repos/acme/trading-exile/actions/workflows/ci.yml/runs": {
        json: { total_count: 0, workflow_runs: [] },
      },
    },
  });
  const tree = plantTree({
    "coverage/coverage-summary.json": coverageSummary(),
  });

  const { code, lines } = await runGateCli({
    id: "coverage",
    tree,
    env: github.env,
  });

  expect({ code, lastTwoLines: lines.slice(-2) }).toEqual({
    code: 0,
    lastTwoLines: [
      "no green run on the base branch to ratchet against",
      "Coverage gate PASSED",
    ],
  });
}, 60_000);

test("fails naming the floor and the value of each metric that dropped below the last green development run, and only those", async () => {
  const github = await startFakeGitHubWithGreenFloor(
    coverageSummary({ lines: 185, branches: 48, functions: 32 }),
  );
  const tree = plantTree({
    "coverage/coverage-summary.json": coverageSummary(),
  });

  const { code, lines } = await runGateCli({
    id: "coverage",
    tree,
    env: github.env,
  });

  const report = lines.slice(0, -1);
  const linesNaming = (metric: CoverageMetricName) =>
    report.filter((line) => new RegExp(`\\b${metric}\\b`, "i").test(line));
  const namedMetrics = coverageMetricNames.filter(
    (metric) => linesNaming(metric).length > 0,
  );
  const dropsReadable = {
    lines: linesNaming("lines").every(
      (line) =>
        mentionsPercentage(line, "92.5") && mentionsPercentage(line, "90"),
    ),
    branches: linesNaming("branches").every(
      (line) =>
        mentionsPercentage(line, "80") && mentionsPercentage(line, "75"),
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
}, 60_000);

test("passes against the last green development run when every metric holds at or above its floor, an equal metric included", async () => {
  const github = await startFakeGitHubWithGreenFloor(
    coverageSummary({
      lines: 180,
      statements: 185,
      functions: 30,
      branches: 40,
    }),
  );
  const tree = plantTree({
    "coverage/coverage-summary.json": coverageSummary(),
  });

  const { code, lines } = await runGateCli({
    id: "coverage",
    tree,
    env: github.env,
  });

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
}, 60_000);

const runsWithWrongRunsAboveTheFloor: readonly WorkflowRunFixture[] = [
  {
    id: 7007,
    event: "push",
    headBranch: "development",
    conclusion: "failure",
    createdAt: "2026-12-04T17:00:00Z",
    artifact: { summary: coverageSummary({ statements: 200 }) },
  },
  {
    id: 7006,
    event: "push",
    headBranch: "development",
    conclusion: "cancelled",
    createdAt: "2026-12-04T16:00:00Z",
    artifact: { summary: coverageSummary({ functions: 36 }) },
  },
  {
    id: 7005,
    event: "pull_request",
    headBranch: "feature",
    conclusion: "success",
    createdAt: "2026-12-04T15:00:00Z",
    artifact: { summary: coverageSummary() },
  },
  {
    id: 7004,
    event: "push",
    headBranch: "production",
    conclusion: "success",
    createdAt: "2026-12-04T14:00:00Z",
    artifact: { summary: coverageSummary({ lines: 185, statements: 200 }) },
  },
  {
    id: 7003,
    event: "push",
    headBranch: "development",
    conclusion: "success",
    createdAt: "2026-12-04T13:00:00Z",
    artifact: {
      summary: coverageSummary({ functions: 36, branches: 50 }),
      expired: true,
    },
  },
  {
    id: 7002,
    event: "push",
    headBranch: "development",
    conclusion: "success",
    createdAt: "2026-12-04T12:00:00Z",
    artifact: { summary: coverageSummary({ lines: 185 }) },
  },
  {
    id: 7001,
    event: "push",
    headBranch: "development",
    conclusion: "success",
    createdAt: "2026-12-04T11:00:00Z",
    artifact: { summary: coverageSummary({ branches: 50 }) },
  },
];

const metricsNamedInReport = (lines: readonly string[]) =>
  coverageMetricNames.filter((metric) =>
    lines
      .slice(0, -1)
      .some((line) => new RegExp(`\\b${metric}\\b`, "i").test(line)),
  );

test("takes the floor from the newest green development push run with a live coverage summary, never from a newer red, cancelled, pull request, other-branch or expired run", async () => {
  const github = await startFakeGitHubWithRuns(runsWithWrongRunsAboveTheFloor);
  const tree = plantTree({
    "coverage/coverage-summary.json": coverageSummary(),
  });

  const { code, lines } = await runGateCli({
    id: "coverage",
    tree,
    env: github.env,
  });

  expect({
    failed: code !== 0,
    verdict: lines.at(-1),
    namedMetrics: metricsNamedInReport(lines),
  }).toEqual({
    failed: true,
    verdict: expect.stringMatching(/^Coverage gate FAILED/),
    namedMetrics: ["lines"],
  });
}, 60_000);

test("takes the floor from development for a pull request into production", async () => {
  const github = await startFakeGitHubWithRuns(runsWithWrongRunsAboveTheFloor);
  const tree = plantTree({
    "coverage/coverage-summary.json": coverageSummary(),
  });

  const { code, lines } = await runGateCli({
    id: "coverage",
    tree,
    env: {
      ...github.env,
      GITHUB_WORKFLOW_REF:
        "acme/trading-exile/.github/workflows/ci.yml@refs/pull/7/merge",
      GITHUB_EVENT_NAME: "pull_request",
      GITHUB_REF: "refs/pull/7/merge",
      GITHUB_BASE_REF: "production",
      GITHUB_HEAD_REF: "development",
    },
  });

  expect({
    failed: code !== 0,
    verdict: lines.at(-1),
    namedMetrics: metricsNamedInReport(lines),
  }).toEqual({
    failed: true,
    verdict: expect.stringMatching(/^Coverage gate FAILED/),
    namedMetrics: ["lines"],
  });
}, 60_000);

const unreadableAnswers: readonly {
  answer: string;
  path: string;
  response: FakeGitHubResponse;
  status?: string;
}[] = [
  {
    answer: "a 500 on the runs listing",
    path: "/repos/acme/trading-exile/actions/workflows/ci.yml/runs",
    response: { status: 500, json: { message: "Server Error" } },
    status: "500",
  },
  {
    answer: "a 403 with GitHub's JSON message on the runs listing",
    path: "/repos/acme/trading-exile/actions/workflows/ci.yml/runs",
    response: {
      status: 403,
      json: {
        message: "Resource not accessible by integration",
        documentation_url: "https://docs.github.com/rest",
      },
    },
    status: "403",
  },
  {
    answer: "a 200 whose body is not JSON on the runs listing",
    path: "/repos/acme/trading-exile/actions/workflows/ci.yml/runs",
    response: {
      bytes: strToU8("<html>Bad gateway</html>"),
      contentType: "text/html",
    },
  },
  {
    answer: "a 500 on the green run's artifacts listing",
    path: "/repos/acme/trading-exile/actions/runs/4242/artifacts",
    response: { status: 500, json: { message: "Server Error" } },
    status: "500",
  },
  {
    answer: "a 500 on the green run's archive download",
    path: "/repos/acme/trading-exile/actions/artifacts/104242/zip",
    response: { status: 500, json: { message: "Server Error" } },
    status: "500",
  },
];

test.each(unreadableAnswers)(
  "ends on COULD NOT RUN naming the request on $answer, never passing",
  async ({ path, response, status }) => {
    const github = await startFakeGitHubWithRuns(
      [
        {
          id: 4242,
          event: "push",
          headBranch: "development",
          conclusion: "success",
          artifact: { summary: coverageSummary() },
        },
      ],
      { answers: { [`GET ${path}`]: response } },
    );
    const tree = plantTree({
      "coverage/coverage-summary.json": coverageSummary(),
    });

    const { code, lines } = await runGateCli({
      id: "coverage",
      tree,
      env: github.env,
    });

    const requestPath = path
      .replace("/repos/acme/trading-exile", "")
      .replaceAll(".", "\\.");
    const statusLookahead = status === undefined ? "" : `(?=.*\\b${status}\\b)`;
    expect({
      failed: code !== 0,
      verdict: lines.at(-1),
      passingLines: lines.filter(
        (line) =>
          line.includes("Coverage gate PASSED") ||
          line.includes("no green run on the base branch to ratchet against"),
      ),
    }).toEqual({
      failed: true,
      verdict: expect.stringMatching(
        new RegExp(
          `^Coverage gate COULD NOT RUN: (?=.*${requestPath})${statusLookahead}`,
        ),
      ),
      passingLines: [],
    });
  },
  60_000,
);

const answersMissingTheirList: readonly {
  answer: string;
  path: string;
  json: unknown;
  missingList: "workflow_runs" | "artifacts";
}[] = [
  {
    answer: "a runs listing with no workflow_runs",
    path: "/repos/acme/trading-exile/actions/workflows/ci.yml/runs",
    json: { total_count: 0 },
    missingList: "workflow_runs",
  },
  {
    answer: "a runs listing whose workflow_runs is not an array",
    path: "/repos/acme/trading-exile/actions/workflows/ci.yml/runs",
    json: { total_count: 0, workflow_runs: {} },
    missingList: "workflow_runs",
  },
  {
    answer: "a green run's artifacts listing with no artifacts",
    path: "/repos/acme/trading-exile/actions/runs/4242/artifacts",
    json: { total_count: 1 },
    missingList: "artifacts",
  },
];

test.each(answersMissingTheirList)(
  "ends on COULD NOT RUN naming the missing list on $answer, never reading it as no green run",
  async ({ path, json, missingList }) => {
    const github = await startFakeGitHubWithRuns(
      [
        {
          id: 4242,
          event: "push",
          headBranch: "development",
          conclusion: "success",
          artifact: { summary: coverageSummary() },
        },
      ],
      { answers: { [`GET ${path}`]: { json } } },
    );
    const tree = plantTree({
      "coverage/coverage-summary.json": coverageSummary(),
    });

    const { code, lines } = await runGateCli({
      id: "coverage",
      tree,
      env: github.env,
    });

    expect({
      failed: code !== 0,
      verdict: lines.at(-1),
      passingLines: lines.filter(
        (line) =>
          line.includes("Coverage gate PASSED") ||
          line.includes("no green run on the base branch to ratchet against"),
      ),
    }).toEqual({
      failed: true,
      verdict: expect.stringMatching(
        new RegExp(`^Coverage gate COULD NOT RUN: (?=.*\\b${missingList}\\b)`),
      ),
      passingLines: [],
    });
  },
  60_000,
);

test("ends on COULD NOT RUN naming the coverage summary when it measured no line, never passing over an empty tree", async () => {
  const github = await startFakeGitHubWithRuns([]);
  const tree = plantTree({
    "coverage/coverage-summary.json": coverageSummaryMeasuringNoLine(),
  });

  const { code, lines } = await runGateCli({
    id: "coverage",
    tree,
    env: github.env,
  });

  expect({
    failed: code !== 0,
    verdict: lines.at(-1),
    passingLines: lines.filter(
      (line) =>
        line.includes("Coverage gate PASSED") ||
        line.includes("no green run on the base branch to ratchet against"),
    ),
  }).toEqual({
    failed: true,
    verdict: expect.stringMatching(
      /^Coverage gate COULD NOT RUN: (?=.*coverage\/coverage-summary\.json)/,
    ),
    passingLines: [],
  });
}, 60_000);
