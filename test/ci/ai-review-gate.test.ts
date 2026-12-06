// @vitest-environment node
import { expect, test } from "vitest";

import { plantFakeClaude, withoutOAuthToken } from "@/test/helpers/ai-review";
import { plantTree, runGateCli } from "@/test/helpers/gate-cli";
import { pullRequestEvent } from "@/test/helpers/github-event";
import { scratchDir } from "@/test/helpers/scratch-dir";

test.each([
  { situation: "empty", token: "" },
  { situation: "unset", token: undefined },
])(
  "pnpm gate ai-review ends on COULD NOT RUN naming CLAUDE_CODE_OAUTH_TOKEN, and asks no reviewer, when the token is $situation",
  async ({ token }) => {
    withoutOAuthToken();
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
    withoutOAuthToken();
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
  withoutOAuthToken();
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
