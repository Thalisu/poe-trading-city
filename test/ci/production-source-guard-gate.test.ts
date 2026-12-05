// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";

import { report } from "@/scripts/ci/report";
import { exitCodeOf } from "@/scripts/ci/runner";
import { startFakeGitHub } from "@/test/helpers/fake-github";
import { plantTree, runGateCli } from "@/test/helpers/gate-cli";

const plantEventPayload = (payload: unknown): string => {
  const dir = mkdtempSync(join(tmpdir(), "gate-event-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "event.json");
  writeFileSync(path, JSON.stringify(payload));
  return path;
};

test("fails a pull request into production whose head is a branch other than development, naming that branch", async () => {
  // Imported per test so the subprocess case below still runs while the module cannot load.
  const { gate, judgeSourceBranch } = await import("@/scripts/ci/gates/production-source-guard");
  const outcome = judgeSourceBranch({
    head: { repository: "o/trading-city", ref: "feature/x" },
    base: { repository: "o/trading-city", ref: "production" },
  });

  expect({ code: exitCodeOf(outcome), lastLine: report(gate, outcome).split("\n").at(-1) }).toEqual({
    code: 1,
    lastLine: expect.stringMatching(/^Production source guard gate FAILED.*feature\/x/),
  });
});

test(
  "pnpm gate production-source-guard exits 1 on a pull request into production from a branch other than development, naming that branch",
  async () => {
    const github = await startFakeGitHub({
      "GET /repos/o/trading-city/pulls/7": {
        head: { ref: "feature/x", repo: { full_name: "o/trading-city" } },
        base: { ref: "production", repo: { full_name: "o/trading-city" } },
        changed_files: 1,
      },
    });
    const eventPath = plantEventPayload({
      repository: { full_name: "o/trading-city" },
      pull_request: { number: 7 },
    });
    const tree = plantTree({ "README.md": "fixture\n" });

    const { code, lines, stderr } = await runGateCli({
      id: "production-source-guard",
      tree,
      env: { ...github.env, GITHUB_EVENT_PATH: eventPath },
    });

    expect({ code, lastLine: lines.at(-1), stderr }).toEqual({
      code: 1,
      lastLine: expect.stringMatching(/^Production source guard gate FAILED.*feature\/x/),
      stderr: expect.anything(),
    });
  },
  60_000,
);

test(
  "fails a pull request into production from a fork's branch named development, naming the head as owner/name:development",
  async () => {
    const { gate, judgeSourceBranch } = await import("@/scripts/ci/gates/production-source-guard");
    const outcome = judgeSourceBranch({
      head: { repository: "someone/trading-city", ref: "development" },
      base: { repository: "o/trading-city", ref: "production" },
    });
    const github = await startFakeGitHub({
      "GET /repos/o/trading-city/pulls/7": {
        head: { ref: "development", repo: { full_name: "someone/trading-city" } },
        base: { ref: "production", repo: { full_name: "o/trading-city" } },
        changed_files: 1,
      },
    });
    const eventPath = plantEventPayload({
      repository: { full_name: "o/trading-city" },
      pull_request: { number: 7 },
    });
    const tree = plantTree({ "README.md": "fixture\n" });

    const cli = await runGateCli({
      id: "production-source-guard",
      tree,
      env: { ...github.env, GITHUB_EVENT_PATH: eventPath },
    });

    const failedNamingForkHead = expect.stringMatching(
      /^Production source guard gate FAILED.*someone\/trading-city:development/,
    );
    expect({
      inProcess: { code: exitCodeOf(outcome), lastLine: report(gate, outcome).split("\n").at(-1) },
      cli: { code: cli.code, lastLine: cli.lines.at(-1) },
    }).toEqual({
      inProcess: { code: 1, lastLine: failedNamingForkHead },
      cli: { code: 1, lastLine: failedNamingForkHead },
    });
  },
  60_000,
);

test(
  "passes a pull request into production from development of the same repository",
  async () => {
    const { gate, judgeSourceBranch } = await import("@/scripts/ci/gates/production-source-guard");
    const outcome = judgeSourceBranch({
      head: { repository: "o/trading-city", ref: "development" },
      base: { repository: "o/trading-city", ref: "production" },
    });
    const github = await startFakeGitHub({
      "GET /repos/o/trading-city/pulls/7": {
        head: { ref: "development", repo: { full_name: "o/trading-city" } },
        base: { ref: "production", repo: { full_name: "o/trading-city" } },
        changed_files: 1,
      },
    });
    const eventPath = plantEventPayload({
      repository: { full_name: "o/trading-city" },
      pull_request: { number: 7 },
    });
    const tree = plantTree({ "README.md": "fixture\n" });

    const cli = await runGateCli({
      id: "production-source-guard",
      tree,
      env: { ...github.env, GITHUB_EVENT_PATH: eventPath },
    });

    expect({
      inProcess: { code: exitCodeOf(outcome), lastLine: report(gate, outcome).split("\n").at(-1) },
      cli: { code: cli.code, lastLine: cli.lines.at(-1) },
    }).toEqual({
      inProcess: { code: 0, lastLine: "Production source guard gate PASSED" },
      cli: { code: 0, lastLine: "Production source guard gate PASSED" },
    });
  },
  60_000,
);
