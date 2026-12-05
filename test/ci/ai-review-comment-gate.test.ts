// @vitest-environment node
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

import { startFakeGitHub } from "@/test/helpers/fake-github";
import { plantTree, runGateCli } from "@/test/helpers/gate-cli";
import { plantEventPayload } from "@/test/helpers/github-event";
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
  const comments = "/repos/acme/trading-city/issues/7/comments";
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
  const comment = posted[0]?.body;
  const text =
    typeof comment === "object" &&
    comment !== null &&
    "body" in comment &&
    typeof comment.body === "string"
      ? comment.body
      : "";
  expect(text).toContain(head.slice(0, 7));
  for (const finding of findings)
    expect(text).toMatch(findingOnOneLine(finding));
}, 60_000);
