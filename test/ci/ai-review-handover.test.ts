// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

import {
  commitOnTop,
  plantFakeClaude,
  reviewerResult,
  runAiReview,
  runReviewOfOneChange,
  withoutOAuthToken,
} from "@/test/helpers/ai-review";
import { plantTree } from "@/test/helpers/gate-cli";
import { scratchDir } from "@/test/helpers/scratch-dir";

test("pnpm gate ai-review reviews the diff from the pull request's base to the payload's head, not the checked-out commit, and records that head in the review it hands to the comment step", async () => {
  withoutOAuthToken();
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

  const { code, lines } = await runAiReview({
    claude,
    tree,
    base,
    head,
    runnerTemp,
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

test("pnpm gate ai-review passes without judging severity and hands the comment step every finding the reviewer answered in the agreed shape", async () => {
  withoutOAuthToken();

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
