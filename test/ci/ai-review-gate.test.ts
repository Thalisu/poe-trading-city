// @vitest-environment node
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";
import {
  plantEventPayload,
  pullRequestEvent,
} from "@/test/helpers/github-event";
import { atRepositoryRoot } from "@/test/helpers/repository-root";
import { scratchDir } from "@/test/helpers/scratch-dir";

/**
 * Plants a fake `claude` CLI that prints `answer` on stdout and `stderr` on stderr, then exits with `exitCode`
 * (0 by default), and keeps the stdin of every start (one file per start, in start order) so a test can read what
 * each run handed the reviewer.
 */
const plantFakeClaude = ({
  answer = "{}",
  stderr = "",
  exitCode = 0,
}: { answer?: string; stderr?: string; exitCode?: number } = {}) => {
  const dir = scratchDir("fake-claude-");
  const bin = join(dir, "bin");
  const stdins = join(dir, "stdins");
  const marker = join(dir, "claude-was-started");
  const answerFile = join(dir, "answer");
  const stderrFile = join(dir, "stderr");
  mkdirSync(bin);
  mkdirSync(stdins);
  writeFileSync(answerFile, `${answer}\n`);
  writeFileSync(stderrFile, stderr);
  writeFileSync(
    join(bin, "claude"),
    [
      "#!/bin/sh",
      `touch '${marker}'`,
      `n=$(ls '${stdins}' | wc -l)`,
      `cat > '${stdins}/'$(printf '%04d' "$n")`,
      `cat '${answerFile}'`,
      `cat '${stderrFile}' >&2`,
      `exit ${exitCode}`,
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "claude"), 0o755);
  return {
    path: `${bin}${delimiter}${process.env.PATH ?? ""}`,
    wasStarted: () => existsSync(marker),
    receivedStdins: () =>
      readdirSync(stdins)
        .sort()
        .map((name) => readFileSync(join(stdins, name), "utf8")),
  };
};

/**
 * Commits `files` on top of the checked-out commit, or on top of `onto` (checked out detached first) when given,
 * and leaves the new commit checked out.
 */
const commitOnTop = (
  tree: string,
  files: Record<string, string>,
  { onto }: { onto?: string } = {},
): { base: string; head: string } => {
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=gate-test",
        "-c",
        "user.email=gate-test@example.invalid",
        ...args,
      ],
      { cwd: tree, encoding: "utf8" },
    ).trim();
  if (onto !== undefined) git("checkout", "--quiet", "--detach", onto);
  const base = git("rev-parse", "HEAD");
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(tree, path)), { recursive: true });
    writeFileSync(join(tree, path), content);
  }
  git("add", "--all");
  git("commit", "--quiet", "--no-verify", "--message", "head");
  return { base, head: git("rev-parse", "HEAD") };
};

test.each([
  { situation: "empty", token: "" },
  { situation: "unset", token: undefined },
])(
  "pnpm gate ai-review ends on COULD NOT RUN naming CLAUDE_CODE_OAUTH_TOKEN, and asks no reviewer, when the token is $situation",
  async ({ token }) => {
    vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const claude = plantFakeClaude();
    const tree = plantTree({ "README.md": "fixture\n" });

    const { code, lines } = await runGateCli({
      id: "ai-review",
      tree,
      env: {
        PATH: claude.path,
        GITHUB_EVENT_PATH: pullRequestEvent(),
        RUNNER_TEMP: scratchDir("runner-temp-"),
        ...(token === undefined ? {} : { CLAUDE_CODE_OAUTH_TOKEN: token }),
      },
    });

    expect({
      code,
      lastLine: lines.at(-1),
      reviewerAsked: claude.wasStarted(),
    }).toEqual({
      code: 2,
      lastLine: expect.stringMatching(
        /^AI review gate COULD NOT RUN:.*CLAUDE_CODE_OAUTH_TOKEN/,
      ),
      reviewerAsked: false,
    });
  },
  60_000,
);

test.each([
  {
    fork: "a head repository other than the base repository",
    headRepo: { full_name: "someone/trading-exile" },
  },
  { fork: "a deleted head repository", headRepo: null },
])(
  "pnpm gate ai-review ends green on a single SKIPPED line naming the fork, with no token and no reviewer asked, on a pull request from $fork",
  async ({ headRepo }) => {
    vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const claude = plantFakeClaude();
    const tree = plantTree({ "README.md": "fixture\n" });

    const { code, lines } = await runGateCli({
      id: "ai-review",
      tree,
      env: {
        PATH: claude.path,
        GITHUB_EVENT_PATH: pullRequestEvent({ headRepo }),
        RUNNER_TEMP: scratchDir("runner-temp-"),
      },
    });

    expect({ code, lines, reviewerAsked: claude.wasStarted() }).toEqual({
      code: 0,
      lines: [
        "AI review gate SKIPPED: skipped for a fork pull request; push the branch to the repository to get it reviewed",
      ],
      reviewerAsked: false,
    });
  },
  60_000,
);

test("pnpm gate ai-review ends green on a single SKIPPED line naming Dependabot, with no token and no reviewer asked, on a Dependabot pull request", async () => {
  vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const claude = plantFakeClaude();
  const tree = plantTree({ "README.md": "fixture\n" });

  const { code, lines } = await runGateCli({
    id: "ai-review",
    tree,
    env: {
      PATH: claude.path,
      GITHUB_EVENT_PATH: pullRequestEvent({ login: "dependabot[bot]" }),
      RUNNER_TEMP: scratchDir("runner-temp-"),
    },
  });

  expect({ code, lines, reviewerAsked: claude.wasStarted() }).toEqual({
    code: 0,
    lines: ["AI review gate SKIPPED: skipped for a Dependabot pull request"],
    reviewerAsked: false,
  });
}, 60_000);

test.each([
  { touched: "README.md", content: "fixture, edited\n" },
  {
    touched: "app/page.tsx",
    content: "export default function Page() {\n  return null;\n}\n",
  },
])(
  "pnpm gate ai-review asks the deploy-readiness reviewer for the Supabase migration, Vercel environment variable and repository secret a Release needs, on a diff touching only $touched",
  async ({ touched, content }) => {
    vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const claude = plantFakeClaude({
      answer: JSON.stringify({
        type: "result",
        is_error: false,
        result: "No findings.",
      }),
    });
    const tree = plantTree({
      "README.md": "fixture\n",
      "app/page.tsx": "export default function Page() {}\n",
    });
    const { base, head } = commitOnTop(tree, { [touched]: content });

    const { code, lines } = await runGateCli({
      id: "ai-review",
      tree,
      env: {
        PATH: claude.path,
        CLAUDE_CODE_OAUTH_TOKEN: "fixture-oauth-token",
        GITHUB_EVENT_PATH: plantEventPayload({
          pull_request: {
            number: 7,
            user: { login: "a-maintainer" },
            base: { sha: base, repo: { full_name: "o/trading-exile" } },
            head: { sha: head, repo: { full_name: "o/trading-exile" } },
          },
        }),
        RUNNER_TEMP: scratchDir("runner-temp-"),
      },
    });

    expect({
      code,
      lastLine: lines.at(-1),
      reviewerPrompts: claude.receivedStdins(),
    }).toEqual({
      code: 0,
      lastLine: "AI review gate PASSED",
      reviewerPrompts: [
        expect.stringMatching(
          /^(?=[\s\S]*supabase migration)(?=[\s\S]*vercel environment variable)(?=[\s\S]*repository secret)/i,
        ),
      ],
    });
  },
  60_000,
);

test("pnpm gate ai-review reviews the diff from the pull request's base to the payload's head, not the checked-out commit, and records that head in the review it hands to the comment step", async () => {
  vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const claude = plantFakeClaude({
    answer: JSON.stringify({
      type: "result",
      is_error: false,
      result: "No findings.",
    }),
  });
  const tree = plantTree({ "README.md": "fixture\n" });
  const { base, head } = commitOnTop(tree, {
    "README.md": "fixture\nhead-change\n",
  });
  const { head: checkedOut } = commitOnTop(
    tree,
    { "README.md": "fixture\nmerge-ref-change\n" },
    { onto: base },
  );
  const runnerTemp = scratchDir("runner-temp-");

  const { code, lines } = await runGateCli({
    id: "ai-review",
    tree,
    env: {
      PATH: claude.path,
      CLAUDE_CODE_OAUTH_TOKEN: "fixture-oauth-token",
      GITHUB_EVENT_PATH: plantEventPayload({
        pull_request: {
          number: 7,
          user: { login: "a-maintainer" },
          base: { sha: base, repo: { full_name: "o/trading-exile" } },
          head: { sha: head, repo: { full_name: "o/trading-exile" } },
        },
      }),
      RUNNER_TEMP: runnerTemp,
    },
  });

  expect(checkedOut).not.toBe(head);
  expect({
    code,
    lastLine: lines.at(-1),
    reviewerPrompts: claude.receivedStdins(),
  }).toEqual({
    code: 0,
    lastLine: "AI review gate PASSED",
    reviewerPrompts: [
      expect.stringMatching(
        /^(?=[\s\S]*head-change)(?![\s\S]*merge-ref-change)/,
      ),
    ],
  });
  expect(
    JSON.parse(readFileSync(join(runnerTemp, "ai-review.json"), "utf8")),
  ).toEqual({ pullRequest: 7, base, head, findings: [] });
}, 60_000);

const reviewerResult = (result: string) =>
  JSON.stringify({ type: "result", is_error: false, result });

const runReviewOfOneChange = async (claude: { path: string }) => {
  const tree = plantTree({ "README.md": "fixture\n" });
  const { base, head } = commitOnTop(tree, {
    "README.md": "fixture, edited\n",
  });
  const runnerTemp = scratchDir("runner-temp-");
  const run = await runGateCli({
    id: "ai-review",
    tree,
    env: {
      PATH: claude.path,
      CLAUDE_CODE_OAUTH_TOKEN: "fixture-oauth-token",
      GITHUB_EVENT_PATH: plantEventPayload({
        pull_request: {
          number: 7,
          user: { login: "a-maintainer" },
          base: { sha: base, repo: { full_name: "o/trading-exile" } },
          head: { sha: head, repo: { full_name: "o/trading-exile" } },
        },
      }),
      RUNNER_TEMP: runnerTemp,
    },
  });
  return { ...run, reviewFile: join(runnerTemp, "ai-review.json") };
};

test.each([
  {
    failure: "the claude CLI exits non-zero",
    fake: { answer: "", stderr: "claude: authentication failed", exitCode: 1 },
  },
  {
    failure: "the claude CLI prints stdout that is not JSON",
    fake: { answer: "not json" },
  },
  {
    failure: "the claude CLI reports an error",
    fake: {
      answer: JSON.stringify({
        type: "result",
        is_error: true,
        result: "rate limited",
      }),
    },
  },
  {
    failure: "the answer is neither a finding nor the no-findings answer",
    fake: { answer: reviewerResult("Looks fine to me.") },
  },
  {
    failure: "one finding line carries a severity outside low, medium and high",
    fake: {
      answer: reviewerResult(
        "- **low** `README.md:1`: typo\n- **critical** `app/page.tsx:3`: unknown severity",
      ),
    },
  },
])(
  "pnpm gate ai-review ends on COULD NOT RUN and hands no review to the comment step when $failure",
  async ({ fake }) => {
    vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });

    const { code, lines, reviewFile } = await runReviewOfOneChange(
      plantFakeClaude(fake),
    );

    expect({
      code,
      lastLine: lines.at(-1),
      reviewHandedOver: existsSync(reviewFile),
    }).toEqual({
      code: 2,
      lastLine: expect.stringMatching(/^AI review gate COULD NOT RUN:/),
      reviewHandedOver: false,
    });
  },
  60_000,
);

test("pnpm gate ai-review ends on COULD NOT RUN carrying the reason and the API status the claude CLI reported on stdout when it exits non-zero with nothing on stderr", async () => {
  vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });

  const { code, lines, reviewFile } = await runReviewOfOneChange(
    plantFakeClaude({
      answer: JSON.stringify({
        type: "result",
        subtype: "success",
        is_error: true,
        api_error_status: 401,
        result: "Failed to authenticate. API Error: 401 Invalid bearer token",
      }),
      exitCode: 1,
    }),
  );

  expect({
    code,
    lastLine: lines.at(-1),
    reviewHandedOver: existsSync(reviewFile),
  }).toEqual({
    code: 2,
    lastLine: expect.stringMatching(
      /^AI review gate COULD NOT RUN:(?=.*\b401\b.*Failed to authenticate\. API Error: 401 Invalid bearer token|.*Failed to authenticate\. API Error: 401 Invalid bearer token.*\b401\b)/,
    ),
    reviewHandedOver: false,
  });
}, 60_000);

test("pnpm gate ai-review ends on COULD NOT RUN carrying at most the last 500 characters of the claude CLI's stdout when it exits non-zero with stdout that is not JSON and nothing on stderr", async () => {
  vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const dropped = "^".repeat(600);
  const kept = "the session expired, log in again <end>".padStart(500, "kept ");

  const { code, lines, reviewFile } = await runReviewOfOneChange(
    plantFakeClaude({ answer: `${dropped}${kept}`, exitCode: 1 }),
  );

  expect({
    code,
    lastLine: lines.at(-1),
    reviewHandedOver: existsSync(reviewFile),
  }).toEqual({
    code: 2,
    lastLine: expect.stringMatching(
      new RegExp(`^AI review gate COULD NOT RUN:[^^]*${kept}[^^]*$`),
    ),
    reviewHandedOver: false,
  });
}, 60_000);

test("pnpm gate ai-review ends on COULD NOT RUN saying the claude CLI left no output on stdout or stderr when it exits non-zero having printed nothing on either stream", async () => {
  vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });

  const { code, lines, reviewFile } = await runReviewOfOneChange(
    plantFakeClaude({ answer: "", stderr: "", exitCode: 1 }),
  );

  expect({
    code,
    lastLine: lines.at(-1),
    reviewHandedOver: existsSync(reviewFile),
  }).toEqual({
    code: 2,
    lastLine: expect.stringMatching(
      /^AI review gate COULD NOT RUN:.*no output on stdout or stderr/,
    ),
    reviewHandedOver: false,
  });
}, 60_000);

test("pnpm gate ai-review ends on COULD NOT RUN carrying the reason the claude CLI reported on stdout, with no API status attached, when it exits non-zero with nothing on stderr and its error result names no API status", async () => {
  vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });

  const { code, lines, reviewFile } = await runReviewOfOneChange(
    plantFakeClaude({
      answer: JSON.stringify({
        type: "result",
        subtype: "success",
        is_error: true,
        result: "Usage limit reached for this organization, resets at 5pm",
      }),
      exitCode: 1,
    }),
  );

  expect({
    code,
    lastLine: lines.at(-1),
    reviewHandedOver: existsSync(reviewFile),
  }).toEqual({
    code: 2,
    lastLine: expect.stringMatching(
      /^AI review gate COULD NOT RUN:(?![\s\S]*API status)[\s\S]*Usage limit reached for this organization, resets at 5pm/i,
    ),
    reviewHandedOver: false,
  });
}, 60_000);

test("pnpm gate ai-review passes without judging severity and hands the comment step every finding the reviewer answered in the agreed shape", async () => {
  vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });

  const { code, lines, reviewFile } = await runReviewOfOneChange(
    plantFakeClaude({
      answer: reviewerResult(
        "- **medium** `app/page.tsx:12`: reads VERCEL_TOKEN with no environment variable set\n- **low** `README.md:1`: typo",
      ),
    }),
  );

  expect({ code, lastLine: lines.at(-1) }).toEqual({
    code: 0,
    lastLine: "AI review gate PASSED",
  });
  expect(JSON.parse(readFileSync(reviewFile, "utf8")).findings).toEqual([
    {
      severity: "medium",
      reviewer: "deploy-readiness",
      file: "app/page.tsx",
      line: 12,
      message: "reads VERCEL_TOKEN with no environment variable set",
    },
    {
      severity: "low",
      reviewer: "deploy-readiness",
      file: "README.md",
      line: 1,
      message: "typo",
    },
  ]);
}, 60_000);

test.each([
  { kind: "a unit test file", touched: "lib/foo.test.ts" },
  { kind: "a unit test file", touched: "lib/foo.test.tsx" },
  { kind: "a shared test asset", touched: "test/helpers/clock.ts" },
  { kind: "a shared test asset", touched: "test/mocks/stripe.ts" },
  { kind: "a shared test asset", touched: "test/factories/invoice.ts" },
  { kind: "a shared test asset", touched: "test/fixtures/order.json" },
  { kind: "a shared test asset", touched: "e2e/pages/login.ts" },
  { kind: "a shared test asset", touched: "e2e/data/users.ts" },
  { kind: "a shared test asset", touched: "e2e/backend/seed.ts" },
  { kind: "a shared test asset", touched: "e2e/fixtures/auth.ts" },
  { kind: "an E2E flow", touched: "e2e/checkout.spec.ts" },
])(
  "pnpm gate ai-review asks the testing-policy reviewer, handing it the project's Testing Policy after its prompt and before the diff, on a diff touching only $kind ($touched)",
  async ({ touched }) => {
    vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const policy = readFileSync(
      atRepositoryRoot(".claude/testing-policy/policy.md"),
      "utf8",
    );
    const claude = plantFakeClaude({ answer: reviewerResult("No findings.") });
    const tree = plantTree({ "README.md": "fixture\n" });
    const diffMarker = "reviewed-test-change-marker";
    const { base, head } = commitOnTop(tree, {
      [touched]: `${diffMarker}\n`,
    });

    const { code, lines } = await runGateCli({
      id: "ai-review",
      tree,
      env: {
        PATH: claude.path,
        CLAUDE_CODE_OAUTH_TOKEN: "fixture-oauth-token",
        GITHUB_EVENT_PATH: plantEventPayload({
          pull_request: {
            number: 7,
            user: { login: "a-maintainer" },
            base: { sha: base, repo: { full_name: "o/trading-exile" } },
            head: { sha: head, repo: { full_name: "o/trading-exile" } },
          },
        }),
        RUNNER_TEMP: scratchDir("runner-temp-"),
      },
    });

    const [deployReadiness = "", testingPolicy = ""] = claude.receivedStdins();
    const policyAt = testingPolicy.indexOf(policy);
    const leadingText = testingPolicy.slice(0, Math.max(policyAt, 0));
    expect({
      code,
      lastLine: lines.at(-1),
      reviewersAsked: claude.receivedStdins().length,
      deployReadinessFirst: /supabase migration/i.test(deployReadiness),
      policyHandedOver: policyAt >= 0,
      promptBeforePolicy:
        leadingText.trim() !== "" && !deployReadiness.startsWith(leadingText),
      diffAfterPolicy:
        testingPolicy.indexOf(diffMarker, policyAt + policy.length) >= 0,
    }).toEqual({
      code: 0,
      lastLine: "AI review gate PASSED",
      reviewersAsked: 2,
      deployReadinessFirst: true,
      policyHandedOver: true,
      promptBeforePolicy: true,
      diffAfterPolicy: true,
    });
  },
  60_000,
);

test("pnpm gate ai-review hands the deploy-readiness reviewer the repository's hosting and setup docs after its prompt and before the diff, on a diff touching only README.md", async () => {
  vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const hosting = readFileSync(atRepositoryRoot("docs/hosting.md"), "utf8");
  const setup = readFileSync(atRepositoryRoot("SETUP.md"), "utf8");
  const claude = plantFakeClaude({ answer: reviewerResult("No findings.") });
  const tree = plantTree({ "README.md": "fixture\n" });
  const diffMarker = "reviewed-readme-change-marker";
  const { base, head } = commitOnTop(tree, {
    "README.md": `${diffMarker}\n`,
  });

  const { code, lines } = await runGateCli({
    id: "ai-review",
    tree,
    env: {
      PATH: claude.path,
      CLAUDE_CODE_OAUTH_TOKEN: "fixture-oauth-token",
      GITHUB_EVENT_PATH: plantEventPayload({
        pull_request: {
          number: 7,
          user: { login: "a-maintainer" },
          base: { sha: base, repo: { full_name: "o/trading-exile" } },
          head: { sha: head, repo: { full_name: "o/trading-exile" } },
        },
      }),
      RUNNER_TEMP: scratchDir("runner-temp-"),
    },
  });

  const [deployReadiness = ""] = claude.receivedStdins();
  const hostingAt = deployReadiness.indexOf(hosting);
  const setupAt = deployReadiness.indexOf(setup, hostingAt + hosting.length);
  expect({
    code,
    lastLine: lines.at(-1),
    deployReadinessAsked: /supabase migration/i.test(deployReadiness),
    hostingHandedOver: hostingAt >= 0,
    promptBeforeHosting:
      hostingAt > 0 && deployReadiness.slice(0, hostingAt).trim() !== "",
    setupAfterHosting: hostingAt >= 0 && setupAt >= 0,
    diffAfterSetup:
      setupAt >= 0 &&
      deployReadiness.indexOf(diffMarker, setupAt + setup.length) >= 0,
  }).toEqual({
    code: 0,
    lastLine: "AI review gate PASSED",
    deployReadinessAsked: true,
    hostingHandedOver: true,
    promptBeforeHosting: true,
    setupAfterHosting: true,
    diffAfterSetup: true,
  });
}, 60_000);

test.each([
  { kind: "the sync worker's source", touched: "src/sync/worker.ts" },
  {
    kind: "the sync worker's scheduled workflow",
    touched: ".github/workflows/sync.yml",
  },
])(
  "pnpm gate ai-review asks the sync-resumability reviewer what happens when a run dies halfway and when a scheduled run overlaps the previous one, on a diff touching only $kind ($touched)",
  async ({ touched }) => {
    vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const claude = plantFakeClaude({ answer: reviewerResult("No findings.") });
    const tree = plantTree({ "README.md": "fixture\n" });
    const diffMarker = "reviewed-sync-change-marker";
    const { base, head } = commitOnTop(tree, {
      [touched]: `${diffMarker}\n`,
    });

    const { code, lines } = await runGateCli({
      id: "ai-review",
      tree,
      env: {
        PATH: claude.path,
        CLAUDE_CODE_OAUTH_TOKEN: "fixture-oauth-token",
        GITHUB_EVENT_PATH: plantEventPayload({
          pull_request: {
            number: 7,
            user: { login: "a-maintainer" },
            base: { sha: base, repo: { full_name: "o/trading-exile" } },
            head: { sha: head, repo: { full_name: "o/trading-exile" } },
          },
        }),
        RUNNER_TEMP: scratchDir("runner-temp-"),
      },
    });

    const [deployReadiness = "", syncResumability = ""] =
      claude.receivedStdins();
    const diffAt = syncResumability.indexOf("diff --git");
    const prompt = syncResumability.slice(0, Math.max(diffAt, 0));
    expect({
      code,
      lastLine: lines.at(-1),
      reviewersAsked: claude.receivedStdins().length,
      deployReadinessFirst: /supabase migration/i.test(deployReadiness),
      diffHandedOver: diffAt >= 0 && syncResumability.includes(diffMarker),
      asksAboutRunDyingHalfway: /halfway/i.test(prompt),
      asksAboutOverlappingScheduledRun:
        /overlap|still running|still going/i.test(prompt),
    }).toEqual({
      code: 0,
      lastLine: "AI review gate PASSED",
      reviewersAsked: 2,
      deployReadinessFirst: true,
      diffHandedOver: true,
      asksAboutRunDyingHalfway: true,
      asksAboutOverlappingScheduledRun: true,
    });
  },
  60_000,
);

const sourceOfLines = (count: number) =>
  Array.from(
    { length: count },
    (_, index) => `export const entry${index + 1} = ${index + 1};\n`,
  ).join("");

test("pnpm gate ai-review asks the split-responsibility reviewer, handing it the diff, on a diff that grows a touched file from 390 to 410 lines", async () => {
  vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const claude = plantFakeClaude({ answer: reviewerResult("No findings.") });
  const tree = plantTree({ "lib/ledger.ts": sourceOfLines(390) });
  const { base, head } = commitOnTop(tree, {
    "lib/ledger.ts": sourceOfLines(410),
  });

  const { code, lines } = await runGateCli({
    id: "ai-review",
    tree,
    env: {
      PATH: claude.path,
      CLAUDE_CODE_OAUTH_TOKEN: "fixture-oauth-token",
      GITHUB_EVENT_PATH: plantEventPayload({
        pull_request: {
          number: 7,
          user: { login: "a-maintainer" },
          base: { sha: base, repo: { full_name: "o/trading-exile" } },
          head: { sha: head, repo: { full_name: "o/trading-exile" } },
        },
      }),
      RUNNER_TEMP: scratchDir("runner-temp-"),
    },
  });

  const [deployReadiness = "", splitResponsibility = ""] =
    claude.receivedStdins();
  expect({
    code,
    lastLine: lines.at(-1),
    reviewersAsked: claude.receivedStdins().length,
    deployReadinessFirst: /supabase migration/i.test(deployReadiness),
    secondIsAnotherReviewer:
      splitResponsibility.trim() !== "" &&
      !/supabase migration/i.test(splitResponsibility),
    diffHandedOver:
      splitResponsibility.includes("diff --git") &&
      splitResponsibility.includes("export const entry410 = 410;"),
  }).toEqual({
    code: 0,
    lastLine: "AI review gate PASSED",
    reviewersAsked: 2,
    deployReadinessFirst: true,
    secondIsAnotherReviewer: true,
    diffHandedOver: true,
  });
}, 60_000);

test.each([
  {
    situation: "ends at exactly 400 lines, grown from 390",
    before: sourceOfLines(390),
    after: sourceOfLines(400),
  },
  {
    situation: "stays at 450 lines with one line edited in place",
    before: sourceOfLines(450),
    after: sourceOfLines(450).replace(
      "export const entry1 = 1;",
      "export const entry1 = 100;",
    ),
  },
  {
    situation: "shrinks from 450 to 440 lines",
    before: sourceOfLines(450),
    after: sourceOfLines(440),
  },
])(
  "pnpm gate ai-review asks only the deploy-readiness reviewer, not the split-responsibility one, on a diff where the touched file $situation",
  async ({ before, after }) => {
    vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const claude = plantFakeClaude({ answer: reviewerResult("No findings.") });
    const tree = plantTree({ "lib/ledger.ts": before });
    const { base, head } = commitOnTop(tree, { "lib/ledger.ts": after });

    const { code, lines } = await runGateCli({
      id: "ai-review",
      tree,
      env: {
        PATH: claude.path,
        CLAUDE_CODE_OAUTH_TOKEN: "fixture-oauth-token",
        GITHUB_EVENT_PATH: plantEventPayload({
          pull_request: {
            number: 7,
            user: { login: "a-maintainer" },
            base: { sha: base, repo: { full_name: "o/trading-exile" } },
            head: { sha: head, repo: { full_name: "o/trading-exile" } },
          },
        }),
        RUNNER_TEMP: scratchDir("runner-temp-"),
      },
    });

    expect({
      code,
      lastLine: lines.at(-1),
      reviewerPrompts: claude.receivedStdins(),
    }).toEqual({
      code: 0,
      lastLine: "AI review gate PASSED",
      reviewerPrompts: [expect.stringMatching(/supabase migration/i)],
    });
  },
  60_000,
);

test("pnpm gate ai-review passes and prints, above its verdict, one warning naming the reviewer and the path for each mandatory path that matches no tracked file", async () => {
  vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", undefined);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const claude = plantFakeClaude({ answer: reviewerResult("No findings.") });
  const tree = plantTree({
    "README.md": "fixture\n",
    "lib/a.test.ts": "fixture\n",
    "test/helpers/h.ts": "fixture\n",
    "src/sync/worker.ts": "fixture\n",
  });
  const { base, head } = commitOnTop(tree, {
    "README.md": "fixture, edited\n",
  });

  const { code, lines } = await runGateCli({
    id: "ai-review",
    tree,
    env: {
      PATH: claude.path,
      CLAUDE_CODE_OAUTH_TOKEN: "fixture-oauth-token",
      GITHUB_EVENT_PATH: plantEventPayload({
        pull_request: {
          number: 7,
          user: { login: "a-maintainer" },
          base: { sha: base, repo: { full_name: "o/trading-exile" } },
          head: { sha: head, repo: { full_name: "o/trading-exile" } },
        },
      }),
      RUNNER_TEMP: scratchDir("runner-temp-"),
    },
  });

  const unmatched = [
    ["testing-policy", "**/*.test.tsx"],
    ["testing-policy", "test/mocks/**"],
    ["testing-policy", "test/factories/**"],
    ["testing-policy", "test/fixtures/**"],
    ["testing-policy", "e2e/*.spec.ts"],
    ["testing-policy", "e2e/pages/**"],
    ["testing-policy", "e2e/data/**"],
    ["testing-policy", "e2e/backend/**"],
    ["testing-policy", "e2e/fixtures/**"],
    ["sync-resumability", ".github/workflows/sync.yml"],
  ];
  expect({
    code,
    lastLine: lines.at(-1),
    warnings: lines
      .slice(0, -1)
      .filter((line) => line.includes("matches no tracked file"))
      .toSorted(),
  }).toEqual({
    code: 0,
    lastLine: "AI review gate PASSED",
    warnings: unmatched
      .map(
        ([reviewer, pattern]) =>
          `${reviewer}: mandatory path ${pattern} matches no tracked file`,
      )
      .toSorted(),
  });
}, 60_000);
