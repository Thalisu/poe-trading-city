// @vitest-environment node
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { expect, onTestFinished, test, vi } from "vitest";

import { plantTree, runGateCli } from "@/test/helpers/gate-cli";
import { plantEventPayload } from "@/test/helpers/github-event";

const scratchDir = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const plantFakeClaude = () => {
  const dir = scratchDir("fake-claude-");
  const bin = join(dir, "bin");
  const marker = join(dir, "claude-was-started");
  mkdirSync(bin);
  writeFileSync(
    join(bin, "claude"),
    `#!/bin/sh\ntouch '${marker}'\necho '{}'\n`,
  );
  chmodSync(join(bin, "claude"), 0o755);
  return {
    path: `${bin}${delimiter}${process.env.PATH ?? ""}`,
    wasStarted: () => existsSync(marker),
  };
};

const pullRequestEvent = () =>
  plantEventPayload({
    pull_request: {
      number: 7,
      base: { sha: "1111111111111111111111111111111111111111" },
      head: { sha: "2222222222222222222222222222222222222222" },
    },
  });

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
