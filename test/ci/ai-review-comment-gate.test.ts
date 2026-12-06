// @vitest-environment node
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";

import {
  type FakeGitHubResponse,
  startFakeGitHub,
} from "@/test/helpers/fake-github";
import { plantTree, runGateCli } from "@/test/helpers/gate-cli";
import {
  plantEventPayload,
  pullRequestEvent,
} from "@/test/helpers/github-event";
import { scratchDir } from "@/test/helpers/scratch-dir";

const findingOnOneLine = ({
  severity,
  reviewer,
  file,
  line,
}: {
  severity: string;
  reviewer: string;
  file: string;
  line: number;
}) =>
  new RegExp(
    `^(?=.*\\b${severity}\\b)(?=.*${reviewer})(?=.*${file.replaceAll(".", "\\.")})(?=.*\\b${line}\\b).*$`,
    "m",
  );

const commentBody = (sent: unknown): string =>
  typeof sent === "object" &&
  sent !== null &&
  "body" in sent &&
  typeof sent.body === "string"
    ? sent.body
    : "";

test("pnpm gate ai-review-comment posts one comment on the pull request listing every finding with its severity, reviewer, file and line, and the head commit it reviewed", async () => {
  const head = "c0ffee5a1b2c3d4e5f60718293a4b5c6d7e8f901";
  const findings = [
    {
      severity: "low",
      reviewer: "deploy-readiness",
      file: "app/page.tsx",
      line: 4817,
      message: "reads VERCEL_TOKEN with no environment variable set",
    },
    {
      severity: "low",
      reviewer: "deploy-readiness",
      file: "supabase/config.toml",
      line: 2093,
      message: "new table has no migration",
    },
  ];
  const runnerTemp = scratchDir("runner-temp-");
  writeFileSync(
    join(runnerTemp, "ai-review.json"),
    JSON.stringify({
      pullRequest: 7,
      base: "1111111111111111111111111111111111111111",
      head,
      findings,
    }),
  );
  const comments = "/repos/acme/trading-exile/issues/7/comments";
  const github = await startFakeGitHub({
    routes: {
      [`GET ${comments}`]: { json: [] },
      [`POST ${comments}`]: { status: 201, json: { id: 1 } },
    },
  });

  await runGateCli({
    id: "ai-review-comment",
    tree: plantTree({ "README.md": "fixture\n" }),
    env: {
      ...github.env,
      GITHUB_EVENT_PATH: plantEventPayload({
        pull_request: {
          number: 7,
          base: { sha: "1111111111111111111111111111111111111111" },
          head: { sha: head },
        },
      }),
      RUNNER_TEMP: runnerTemp,
    },
  });

  const posted = github.requests.filter((request) => request.method === "POST");
  expect(posted).toEqual([
    {
      method: "POST",
      pathname: comments,
      body: { body: expect.any(String) },
    },
  ]);
  const text = commentBody(posted[0]?.body);
  expect(text).toContain(head.slice(0, 7));
  for (const finding of findings)
    expect(text).toMatch(findingOnOneLine(finding));
}, 60_000);

test("pnpm gate ai-review-comment lists the findings of the testing-policy, split-responsibility and sync-resumability reviewers in the pull request comment, each with its reviewer, file and line", async () => {
  const head = "7e57ab1e7e57ab1e7e57ab1e7e57ab1e7e57ab1e";
  const findings = [
    {
      severity: "low",
      reviewer: "testing-policy",
      file: "test/ci/root-gates.test.ts",
      line: 3187,
      message: "asserts on a call count instead of an outcome",
    },
    {
      severity: "low",
      reviewer: "split-responsibility",
      file: "scripts/ci/gates/ai-review.ts",
      line: 4523,
      message: "file grew past 400 lines carrying two responsibilities",
    },
    {
      severity: "low",
      reviewer: "sync-resumability",
      file: "scripts/sync/worker.ts",
      line: 6091,
      message: "restart loses the cursor of the batch in flight",
    },
  ];
  const runnerTemp = scratchDir("runner-temp-");
  writeFileSync(
    join(runnerTemp, "ai-review.json"),
    JSON.stringify({
      pullRequest: 7,
      base: "1111111111111111111111111111111111111111",
      head,
      findings,
    }),
  );
  const comments = "/repos/acme/trading-exile/issues/7/comments";
  const github = await startFakeGitHub({
    routes: {
      [`GET ${comments}`]: { json: [] },
      [`POST ${comments}`]: { status: 201, json: { id: 1 } },
    },
  });

  await runGateCli({
    id: "ai-review-comment",
    tree: plantTree({ "README.md": "fixture\n" }),
    env: {
      ...github.env,
      GITHUB_EVENT_PATH: plantEventPayload({
        pull_request: {
          number: 7,
          base: { sha: "1111111111111111111111111111111111111111" },
          head: { sha: head },
        },
      }),
      RUNNER_TEMP: runnerTemp,
    },
  });

  const posted = github.requests.filter((request) => request.method === "POST");
  expect(posted).toEqual([
    {
      method: "POST",
      pathname: comments,
      body: { body: expect.any(String) },
    },
  ]);
  const text = commentBody(posted[0]?.body);
  for (const finding of findings)
    expect(text).toMatch(findingOnOneLine(finding));
}, 60_000);

test("pnpm gate ai-review-comment on a new head updates the existing review comment in place with the new head's findings, even when it sits on a later page of the comment list, and posts no second comment", async () => {
  const olderHead = "0123456789abcdef0123456789abcdef01234567";
  const head = "feedfacecafebeef0011223344556677889900aa";
  const findings = [
    {
      severity: "low",
      reviewer: "deploy-readiness",
      file: "app/layout.tsx",
      line: 3571,
      message: "reads SUPABASE_URL with no environment variable set",
    },
  ];
  const runnerTemp = scratchDir("runner-temp-");
  writeFileSync(
    join(runnerTemp, "ai-review.json"),
    JSON.stringify({
      pullRequest: 7,
      base: "1111111111111111111111111111111111111111",
      head,
      findings,
    }),
  );
  const comments = "/repos/acme/trading-exile/issues/7/comments";
  const secondPage = "?per_page=100&page=2";
  const reviewCommentId = 9003;
  const github = await startFakeGitHub({
    routes: (url) => ({
      [`GET ${comments}`]: {
        headers: { link: `<${url}${comments}${secondPage}>; rel="next"` },
        json: [
          {
            id: 9001,
            user: { login: "a-maintainer" },
            body: "Why does the bot write `<!-- ai-review -->` in its comment?",
          },
          {
            id: 9002,
            user: { login: "github-actions[bot]" },
            body: "Preview deployed.",
          },
        ],
      },
      [`GET ${comments}${secondPage}`]: {
        json: [
          {
            id: reviewCommentId,
            user: { login: "github-actions[bot]" },
            body: `<!-- ai-review -->\n## AI review\n\nReviewed head: \`${olderHead}\`\n\nNo findings.\n`,
          },
        ],
      },
      [`PATCH /repos/acme/trading-exile/issues/comments/${reviewCommentId}`]: {
        json: { id: reviewCommentId },
      },
      [`POST ${comments}`]: { status: 201, json: { id: 9004 } },
    }),
  });

  await runGateCli({
    id: "ai-review-comment",
    tree: plantTree({ "README.md": "fixture\n" }),
    env: {
      ...github.env,
      GITHUB_EVENT_PATH: plantEventPayload({
        pull_request: {
          number: 7,
          base: { sha: "1111111111111111111111111111111111111111" },
          head: { sha: head },
        },
      }),
      RUNNER_TEMP: runnerTemp,
    },
  });

  const written = github.requests.filter(
    (request) => request.method === "POST" || request.method === "PATCH",
  );
  expect(written).toEqual([
    {
      method: "PATCH",
      pathname: `/repos/acme/trading-exile/issues/comments/${reviewCommentId}`,
      body: { body: expect.any(String) },
    },
  ]);
  const text = commentBody(written[0]?.body);
  expect(text).toContain(head.slice(0, 7));
  for (const finding of findings)
    expect(text).toMatch(findingOnOneLine(finding));
}, 60_000);

test.each(["medium", "high"])(
  "pnpm gate ai-review-comment goes red on a %s finding, after saving the review comment that lists it",
  async (severity) => {
    const head = "abad1deaabad1deaabad1deaabad1deaabad1dea";
    const blocking = {
      severity,
      reviewer: "deploy-readiness",
      file: "app/api/orders/route.ts",
      line: 6143,
      message: "writes to a table the migrations never create",
    };
    const minor = {
      severity: "low",
      reviewer: "deploy-readiness",
      file: "app/page.tsx",
      line: 2719,
      message: "reads an environment variable that is never set",
    };
    const runnerTemp = scratchDir("runner-temp-");
    writeFileSync(
      join(runnerTemp, "ai-review.json"),
      JSON.stringify({
        pullRequest: 7,
        base: "1111111111111111111111111111111111111111",
        head,
        findings: [blocking, minor],
      }),
    );
    const comments = "/repos/acme/trading-exile/issues/7/comments";
    const github = await startFakeGitHub({
      routes: {
        [`GET ${comments}`]: { json: [] },
        [`POST ${comments}`]: { status: 201, json: { id: 1 } },
      },
    });

    const { code, lines } = await runGateCli({
      id: "ai-review-comment",
      tree: plantTree({ "README.md": "fixture\n" }),
      env: {
        ...github.env,
        GITHUB_EVENT_PATH: plantEventPayload({
          pull_request: {
            number: 7,
            base: { sha: "1111111111111111111111111111111111111111" },
            head: { sha: head },
          },
        }),
        RUNNER_TEMP: runnerTemp,
      },
    });

    expect({ code, lastLine: lines.at(-1) }).toEqual({
      code: 1,
      lastLine: expect.stringMatching(/^AI review gate FAILED/),
    });
    const posted = github.requests.filter(
      (request) => request.method === "POST",
    );
    expect(posted).toEqual([
      {
        method: "POST",
        pathname: comments,
        body: { body: expect.any(String) },
      },
    ]);
    const text = commentBody(posted[0]?.body);
    for (const finding of [blocking, minor])
      expect(text).toMatch(findingOnOneLine(finding));
    expect(lines.filter((line) => line.startsWith("::error "))).toEqual([
      expect.stringMatching(
        new RegExp(
          `^::error file=${blocking.file.replaceAll(".", "\\.")},line=${blocking.line},`,
        ),
      ),
    ]);
  },
  60_000,
);

test("pnpm gate ai-review-comment stays green on low findings alone, printing a line per low finding with its file and line above its verdict, after saving the comment that lists them", async () => {
  const head = "5eed5eed5eed5eed5eed5eed5eed5eed5eed5eed";
  const findings = [
    {
      severity: "low",
      reviewer: "deploy-readiness",
      file: "app/page.tsx",
      line: 8263,
      message: "reads an environment variable that is never set",
    },
    {
      severity: "low",
      reviewer: "deploy-readiness",
      file: "supabase/config.toml",
      line: 5381,
      message: "new table has no migration",
    },
  ];
  const runnerTemp = scratchDir("runner-temp-");
  writeFileSync(
    join(runnerTemp, "ai-review.json"),
    JSON.stringify({
      pullRequest: 7,
      base: "1111111111111111111111111111111111111111",
      head,
      findings,
    }),
  );
  const comments = "/repos/acme/trading-exile/issues/7/comments";
  const github = await startFakeGitHub({
    routes: {
      [`GET ${comments}`]: { json: [] },
      [`POST ${comments}`]: { status: 201, json: { id: 1 } },
    },
  });

  const { code, lines } = await runGateCli({
    id: "ai-review-comment",
    tree: plantTree({ "README.md": "fixture\n" }),
    env: {
      ...github.env,
      GITHUB_EVENT_PATH: plantEventPayload({
        pull_request: {
          number: 7,
          base: { sha: "1111111111111111111111111111111111111111" },
          head: { sha: head },
        },
      }),
      RUNNER_TEMP: runnerTemp,
    },
  });

  expect({ code, lastLine: lines.at(-1) }).toEqual({
    code: 0,
    lastLine: expect.stringMatching(/^AI review gate PASSED/),
  });
  const posted = github.requests.filter((request) => request.method === "POST");
  expect(posted).toEqual([
    {
      method: "POST",
      pathname: comments,
      body: { body: expect.any(String) },
    },
  ]);
  const text = commentBody(posted[0]?.body);
  for (const finding of findings)
    expect(text).toMatch(findingOnOneLine(finding));
  expect(lines.slice(0, -1)).toEqual(
    expect.arrayContaining(
      findings.map((finding) =>
        expect.stringMatching(
          new RegExp(
            `^(?=.*${finding.file.replaceAll(".", "\\.")})(?=.*\\b${finding.line}\\b).*$`,
          ),
        ),
      ),
    ),
  );
}, 60_000);

const notJson = (text: string) => ({
  bytes: new TextEncoder().encode(text),
  contentType: "text/html",
});

const reviewComments = "/repos/acme/trading-exile/issues/7/comments";

const readableReview = JSON.stringify({
  pullRequest: 7,
  base: "1111111111111111111111111111111111111111",
  head: "d1ed1ed1ed1ed1ed1ed1ed1ed1ed1ed1ed1ed1ed",
  findings: [],
});

test.each<{
  situation: string;
  reviewFile: string | null;
  token?: string;
  routes: Record<string, FakeGitHubResponse>;
  reached: readonly string[];
  written: readonly string[];
}>([
  {
    situation: "the GitHub token is empty",
    reviewFile: readableReview,
    token: "",
    routes: {
      [`GET ${reviewComments}`]: { json: [] },
      [`POST ${reviewComments}`]: { status: 201, json: { id: 1 } },
    },
    reached: [],
    written: [],
  },
  {
    situation: "the review file is missing",
    reviewFile: null,
    routes: {
      [`GET ${reviewComments}`]: { json: [] },
      [`POST ${reviewComments}`]: { status: 201, json: { id: 1 } },
    },
    reached: [],
    written: [],
  },
  {
    situation: "the review file is not JSON",
    reviewFile: "{ this is not json",
    routes: {
      [`GET ${reviewComments}`]: { json: [] },
      [`POST ${reviewComments}`]: { status: 201, json: { id: 1 } },
    },
    reached: [],
    written: [],
  },
  {
    situation: "the review file is JSON without the review's fields",
    reviewFile: JSON.stringify({ verdict: "ok", items: [] }),
    routes: {
      [`GET ${reviewComments}`]: { json: [] },
      [`POST ${reviewComments}`]: { status: 201, json: { id: 1 } },
    },
    reached: [],
    written: [],
  },
  {
    situation: "GitHub answers the comment list 404",
    reviewFile: readableReview,
    routes: {
      [`GET ${reviewComments}`]: {
        status: 404,
        json: { message: "Not Found" },
      },
      [`POST ${reviewComments}`]: { status: 201, json: { id: 1 } },
    },
    reached: [`GET ${reviewComments}`],
    written: [],
  },
  {
    situation: "GitHub answers the comment list 500",
    reviewFile: readableReview,
    routes: {
      [`GET ${reviewComments}`]: {
        status: 500,
        json: { message: "Server Error" },
      },
      [`POST ${reviewComments}`]: { status: 201, json: { id: 1 } },
    },
    reached: [`GET ${reviewComments}`],
    written: [],
  },
  {
    situation: "GitHub answers the comment list with a body that is not JSON",
    reviewFile: readableReview,
    routes: {
      [`GET ${reviewComments}`]: notJson("<html>unicorn</html>"),
      [`POST ${reviewComments}`]: { status: 201, json: { id: 1 } },
    },
    reached: [`GET ${reviewComments}`],
    written: [],
  },
  {
    situation: "GitHub answers the save 500",
    reviewFile: readableReview,
    routes: {
      [`GET ${reviewComments}`]: { json: [] },
      [`POST ${reviewComments}`]: {
        status: 500,
        json: { message: "Server Error" },
      },
    },
    reached: [`GET ${reviewComments}`, `POST ${reviewComments}`],
    written: [`POST ${reviewComments}`],
  },
  {
    situation: "GitHub answers the save with a body that is not JSON",
    reviewFile: readableReview,
    routes: {
      [`GET ${reviewComments}`]: { json: [] },
      [`POST ${reviewComments}`]: {
        status: 201,
        ...notJson("<html>unicorn</html>"),
      },
    },
    reached: [`GET ${reviewComments}`, `POST ${reviewComments}`],
    written: [`POST ${reviewComments}`],
  },
])(
  "pnpm gate ai-review-comment ends on COULD NOT RUN with its cause, never a PASSED or FAILED verdict, when $situation",
  async ({ reviewFile, token, routes, reached, written }) => {
    const runnerTemp = scratchDir("runner-temp-");
    if (reviewFile !== null)
      writeFileSync(join(runnerTemp, "ai-review.json"), reviewFile);
    const github = await startFakeGitHub({ routes });

    const { code, lines } = await runGateCli({
      id: "ai-review-comment",
      tree: plantTree({ "README.md": "fixture\n" }),
      env: {
        ...github.env,
        ...(token === undefined ? {} : { GITHUB_TOKEN: token }),
        GITHUB_EVENT_PATH: plantEventPayload({
          pull_request: {
            number: 7,
            base: { sha: "1111111111111111111111111111111111111111" },
            head: { sha: "d1ed1ed1ed1ed1ed1ed1ed1ed1ed1ed1ed1ed1ed" },
          },
        }),
        RUNNER_TEMP: runnerTemp,
      },
    });

    expect({ code, lastLine: lines.at(-1) }).toEqual({
      code: 2,
      lastLine: expect.stringMatching(/^AI review gate COULD NOT RUN: \S/),
    });
    expect(
      lines.filter((line) => /^AI review gate (PASSED|FAILED)/.test(line)),
    ).toEqual([]);
    const received = github.requests.map(
      (request) => `${request.method} ${request.pathname}`,
    );
    expect(received).toEqual(expect.arrayContaining([...reached]));
    expect(
      received.filter((request) => /^(POST|PATCH) /.test(request)),
    ).toEqual(written);
  },
  60_000,
);

const forkSkipLine =
  "AI review gate SKIPPED: skipped for a fork pull request; push the branch to the repository to get it reviewed";

test.each([
  {
    situation: "a fork with a head repository other than the base repository",
    payload: { headRepo: { full_name: "someone/trading-exile" } },
    skipLine: forkSkipLine,
  },
  {
    situation: "a fork whose head repository was deleted",
    payload: { headRepo: null },
    skipLine: forkSkipLine,
  },
  {
    situation: "Dependabot",
    payload: { login: "dependabot[bot]" },
    skipLine: "AI review gate SKIPPED: skipped for a Dependabot pull request",
  },
])(
  "pnpm gate ai-review-comment after a skipped review on a pull request from $situation ends green on the review's own SKIPPED line and sends GitHub nothing",
  async ({ payload, skipLine }) => {
    vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const runnerTemp = scratchDir("runner-temp-");
    const eventPath = pullRequestEvent(payload);
    const github = await startFakeGitHub({
      repository: "o/trading-exile",
      routes: {},
    });
    const review = await runGateCli({
      id: "ai-review",
      tree: plantTree({ "README.md": "fixture\n" }),
      env: { GITHUB_EVENT_PATH: eventPath, RUNNER_TEMP: runnerTemp },
    });

    const { code, lines } = await runGateCli({
      id: "ai-review-comment",
      tree: plantTree({ "README.md": "fixture\n" }),
      env: {
        ...github.env,
        GITHUB_EVENT_PATH: eventPath,
        RUNNER_TEMP: runnerTemp,
      },
    });

    expect({ code, lines, review: review.lines }).toEqual({
      code: 0,
      lines: [skipLine],
      review: [skipLine],
    });
    expect(github.requests).toEqual([]);
  },
  60_000,
);
